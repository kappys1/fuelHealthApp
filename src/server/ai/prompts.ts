import { weekdayName } from "@/lib/dates";
import { type MealKey, MEAL_LABELS } from "@/lib/macros";
import {
  type AthleteProfile,
  currentObjective,
  deriveAge,
  lesionesVigentes,
} from "@/lib/profile";
import type { PlanOptionDTO } from "@/server/db/queries/plan";

/*
  PROMPTS CONGELADOS — copiados LITERALES de 04-IA.md. Solo se interpolan
  variables. Prohibido "mejorarlos" sin re-probar (CLAUDE.md). Cualquier cambio
  de redacción aquí invalida los AC de la Fase 2.

  ATHLETE_CONTEXT es DINÁMICO (doc 10 A2 · principio 9): la plantilla está
  congelada; los valores salen del perfil vigente (nada hardcodeado). `edad` se
  deriva de la fecha de nacimiento y `diasEntrenoSemana` se calcula fuera (del
  mapeo de sesiones) y se interpola aquí.
*/

/**
 * Contexto de atleta COMPLETO (04-IA / doc 10 A2). Plantilla congelada, valores
 * del perfil. Usado en features conversacionales (coach F-IA-6, WOD F-IA-5,
 * preparar-visita F-IA-7, chat F-IA-8). Si no hay peso reciente, se declara ausente.
 */
export function athleteContext(
  p: AthleteProfile,
  pesoReciente: number | null,
  trainingDays: number,
  today: string,
): string {
  const edad = deriveAge(p.fechaNacimiento, today);
  const obj = currentObjective(p);
  const nivel = p.nivel?.trim() ? ` ${p.nivel.trim()}` : "";
  const edadPart = edad != null ? `${edad} años, ` : "";
  const alturaPart = p.alturaCm != null ? `${p.alturaCm} cm, ` : "";
  const supl = p.suplementos?.length ? p.suplementos.join(", ") : "ninguno";
  const objPart = obj
    ? ` **Objetivo actual (desde ${obj.desde}): ${obj.texto}.**`
    : "";
  const nota = p.notaClinica?.trim() ? ` ${p.notaClinica.trim()}.` : "";
  /*
    F26 Fase 1: la ranura {lesiones?} de la plantilla (doc 10 A2) deja de ser una
    lista de zonas y pasa a describir la CAPACIDAD del episodio vigente. La zona
    sola obliga al modelo a suponer, y suponiendo sobre una lesión sobre-frena.
    Solo las VIGENTES: nada de escalar por un hombro que se curó en marzo.
  */
  const vigentes = lesionesVigentes(p).map((l) => {
    const desde = l.desde ? ` (desde ${l.desde})` : "";
    const capacidad = l.capacidad.trim();
    return `${l.zona}${desde}${capacidad ? ` — capacidad: ${capacidad}` : ""}`;
  });
  const lesionesBody = vigentes.join(" | ");
  const lesiones = lesionesBody
    ? ` Lesiones vigentes: ${lesionesBody}${lesionesBody.endsWith(".") ? "" : "."}`
    : "";
  const pesoPart =
    pesoReciente != null ? `${pesoReciente} kg` : "peso reciente no disponible";
  return `Atleta: ${p.deporte}${nivel}, ${edadPart}${alturaPart}${pesoPart}. Programa: ${p.programa}; entrena ${trainingDays} días/semana.${objPart} Suplementos que toma: ${supl}.${nota}${lesiones}`;
}

/**
 * Versión COMPACTA del contexto (doc 10 A2) para las features de estimación
 * (F-IA-1/2/3/4/9). Incluye la cláusula anti-sesgo: el perfil es contexto, NO
 * ajusta las estimaciones (los macros son del alimento, no de la persona).
 * `photoScaleException`: en F-IA-1 la altura/complexión SÍ sirve de referencia de
 * escala de raciones (excepción explícita de A2).
 */
export function athleteContextCompact(
  p: AthleteProfile,
  pesoReciente: number | null,
  opts?: { photoScaleException?: boolean },
): string {
  const obj = currentObjective(p);
  const objText = obj ? obj.texto : "sin objetivo definido";
  const alturaPart = p.alturaCm != null ? `${p.alturaCm} cm, ` : "";
  const pesoPart =
    pesoReciente != null ? `${pesoReciente} kg` : "peso reciente no disponible";
  const base = `Contexto del usuario: ${p.deporte}, ${alturaPart}${pesoPart}, objetivo: ${objText}. El perfil es contexto del usuario; NO ajustes las estimaciones nutricionales según el perfil — los macros son del alimento, no de la persona.`;
  if (opts?.photoScaleException) {
    return `${base} (La altura/complexión SÍ puede servirte como referencia de escala para estimar el tamaño de las raciones en la foto.)`;
  }
  return base;
}

/** Opciones de una comida con la unidad real de su ración pautada. */
export function planOptionsList(options: PlanOptionDTO[]): string {
  if (options.length === 0) return "libre";
  return options
    .map((o) =>
      o.baseG != null
        ? `${o.name} (${o.baseG} ${o.unit} → ${o.kcal} kcal, ${o.prot} g prot)`
        : `${o.name} (${o.kcal} kcal, ${o.prot} g prot)`,
    )
    .join("; ");
}

// ── F-IA-1 · Análisis de foto de comida (bloque texto; el bloque imagen lo añade el cliente) ──
export function photoPrompt(args: {
  contexto: string;
  meal: MealKey;
  kcalObjetivo: number | null;
  protObjetivo: number | null;
  listaOpciones: string;
  note?: string | null;
  /** F29 (DECISIONS #109): la 2ª imagen es el menú del comedor. Sin menú, el
   *  prompt es byte a byte el anterior (test congelado en prompts.test.ts). */
  hasMenu?: boolean;
}): string {
  const mealLabel = MEAL_LABELS[args.meal];
  // F29 · redacción CONGELADA tras validar los casos canónicos 2-5 de F29.
  const menuClause = args.hasMenu
    ? " La SEGUNDA imagen es el MENÚ o carta del comedor donde se sirvió esta comida, con los valores nutricionales que declara para cada plato: trátalo como una aclaración. El menú no es una etiqueta: \"es_etiqueta\" se refiere solo a la PRIMERA imagen. Para cada alimento del plato que aparezca en el menú, devuelve sus kcal y macros DECLARADOS tal como figuran (leídos, no estimados) y en \"gramos\" la ración que declare el menú; si el menú no indica ración, estima los gramos de la foto sin cambiar los valores declarados del plato completo. Lo que no aparezca en el menú, o lo que el menú no cuantifique, estímalo de la foto como siempre. En \"comentario\" di qué correspondencia asumes entre cada alimento de la foto y la línea del menú, y avisa si la ración servida parece distinta de la declarada. Si hay ACLARACIONES DEL USUARIO, prevalecen también sobre el menú."
    : "";
  const noteClause = args.note?.trim()
    ? ` ACLARACIONES DEL USUARIO (prevalecen sobre lo que parezca verse en la foto): "${args.note.trim()}".`
    : "";
  const planContext =
    args.kcalObjetivo != null && args.protObjetivo != null
      ? `de un plan de ${args.kcalObjetivo} kcal y ${args.protObjetivo} g de proteína diarios. Opciones pautadas para esta comida: ${args.listaOpciones}.`
      : "sin una pauta nutricional configurada. No inventes un objetivo ni evalúes encaje con un plan inexistente.";
  const verdict =
    args.kcalObjetivo != null
      ? "Valora si el conjunto encaja con lo pautado (tipo de alimento y tamaño de ración)."
      : "Devuelve encaja_plan: null y limita el comentario a describir la estimación.";
  return `${args.contexto} Eres un nutricionista deportivo. Analiza la foto de esta comida ("${mealLabel}") ${planContext} Identifica CADA alimento por separado, estima su ración en gramos y sus macros. Pero si la imagen es una ETIQUETA o tabla de información nutricional de un producto envasado (con valores de energía y macros impresos «por 100 g» y/o «por ración»), LÉELA en vez de estimar: devuelve "es_etiqueta": true; en "items" UN item con la ración que indique la etiqueta (nombre del producto, "gramos" = la ración en g —o 100 si la etiqueta no da ración— y kcal/macros de ESA ración tal como figuran); y en "producto" los valores POR 100 g de la etiqueta ("base_g": 100 y kcal/macros por 100 g), leídos tal cual, sin estimar. En cualquier otro caso (comida real en un plato, en la mano, en un envase abierto, etc.) devuelve "es_etiqueta": false, "producto": null y analízala con normalidad.${menuClause}${noteClause} ${verdict} Responde SOLO con JSON válido, sin markdown ni texto extra: {"items": [{"nombre": string corto SIN gramos (ej. "Hamburguesa ternera magra"), "gramos": number (ración estimada en g o ml), "kcal": number, "proteina_g": number, "carbohidratos_g": number, "grasa_g": number}], "es_etiqueta": boolean, "producto": {"nombre": string, "base_g": number, "kcal": number, "proteina_g": number, "carbohidratos_g": number, "grasa_g": number}|null, "encaja_plan": boolean|null, "comentario": string breve}`;
}

// ── F-IA-2 · Estimar macros desde texto ──
export function estimatePrompt(descripcion: string, contexto: string): string {
  return `${contexto} Eres un nutricionista. Estima kcal, proteína, hidratos y grasa totales de: "${descripcion}". Usa valores medios de tablas de composición de alimentos (España). Si la descripción es ambigua (p. ej. tipo de leche o corte de carne), asume siempre la variante más común en España, de forma consistente. Responde SOLO con JSON válido, sin markdown: {"kcal": number, "proteina_g": number, "carbohidratos_g": number, "grasa_g": number}`;
}

// ── F-IA-3 · Estimar nueva opción del plan ──
export function planOptionPrompt(
  nombre: string,
  gramos: number | null | undefined,
  contexto: string,
  productos = "",
): string {
  const gramosClause = gramos != null ? ` (ración: ${gramos} g)` : "";
  const productosSection =
    productos !== ""
      ? ` MIS PRODUCTOS (catálogo de Alex, sus etiquetas exactas):\n${productos}\nSi el alimento se corresponde con uno de MIS PRODUCTOS —aunque el texto lo describa de otra forma o el producto forme parte de una preparación (p. ej. una bebida de marca dentro de un café)— devuelve en "producto" el nombre EXACTO de ese producto (tal cual figura en la lista, sin cambiarlo). Si varios productos parecen posibles, mandan los rasgos MÁS ESPECÍFICOS escritos (marca, "0/0%", "sin lactosa", sabor o variante): si identifican un ingrediente dentro de la preparación, devuelve ESE ingrediente aunque exista otro producto genérico parecido a la preparación completa; no elijas un producto solo por compartir palabras generales. En el caso contrario, si el texto coincide con una preparación completa guardada y NO aporta rasgos específicos de otro producto, devuelve esa preparación. NO recalcules sus macros: solo identifícalo (el servidor usará su etiqueta guardada). Si no reconoces ninguno, devuelve "producto": null y estímalo de tablas con normalidad.`
      : "";
  return `${contexto} Eres un nutricionista. Alimento: "${nombre}"${gramosClause}. Estima kcal, proteína, hidratos y grasa de esa ración con valores medios de tablas de composición (España), y clasifícalo en un grupo: "Hidratos", "Proteína", "Verdura", "Grasa" u "Otros". Si la descripción es ambigua (p. ej. tipo de leche o corte de carne), asume siempre la variante más común en España, de forma consistente.${productosSection} Responde SOLO con JSON válido, sin markdown: {"kcal": number, "proteina_g": number, "carbohidratos_g": number, "grasa_g": number, "grupo": string, "producto": string|null}`;
}

// ── F-IA-4 · Volcado del día ──
// F18: recibe el catálogo «Mis productos» ya formateado (productsContext, misma
// doctrina que el chat en F12). El modelo IDENTIFICA el producto (reconocimiento
// semántico); el SERVIDOR recalcula sus macros (applyProductMatches, aritmética
// determinista) → aquí se le pide explícitamente NO recalcular, solo identificar.
export function dayDumpPrompt(
  texto: string,
  kcal: number | null,
  prot: number | null,
  contexto: string,
  productos: string,
): string {
  const planContext =
    kcal != null && prot != null
      ? `plan de ${kcal} kcal, ${prot} g proteína`
      : "sin pauta nutricional configurada";
  const productosSection =
    productos !== ""
      ? ` MIS PRODUCTOS (catálogo de Alex, sus etiquetas exactas):\n${productos}\nSi un item del texto se corresponde con uno de MIS PRODUCTOS —aunque el texto lo describa de otra forma o forme parte de una preparación (p. ej. una bebida de marca dentro de un café)— devuelve en "producto" el nombre EXACTO de ese producto (tal cual figura en la lista, sin cambiarlo); NO recalcules sus macros a partir de tablas: solo identifícalo (el servidor usará su etiqueta guardada). El "nombre" del item sigue describiendo lo que comió o bebió el usuario (la preparación, p. ej. "Café con leche de almendras"); NO copies ahí el nombre del producto: ese va SOLO en "producto". Si un item no coincide con ninguno, devuelve "producto": null y estímalo de tablas con normalidad.`
      : "";
  return `${contexto} Registro dictado de comidas de un día (${planContext}). Texto del usuario: "${texto}". Trocéalo en items de comida. Para cada item asigna: comida ("almuerzo","comida","merienda","cena" o "extra" si no está claro), nombre corto, gramos (la ración en gramos SOLO cuando sea razonable estimarla; si el item no tiene una cantidad estimable —p. ej. "un puñado de nueces", "una sopa"— devuelve gramos: null; NUNCA inventes una cifra por rellenar el campo), y estima kcal, proteína, hidratos y grasa con valores medios de tablas españolas (ante ambigüedad, la variante más común, de forma consistente).${productosSection} Responde SOLO con JSON válido, sin markdown: {"items":[{"comida":string,"nombre":string,"gramos":number|null,"producto":string|null,"proteina_g":number,"kcal":number,"carbohidratos_g":number,"grasa_g":number}]}`;
}

// ── F-IA-5 · Analizar sesión pegada (WOD) ──
export function wodPrompt(textoPegado: string, contexto: string): string {
  return `${contexto} Sesión de entrenamiento:\n\n${textoPegado}\n\nEstima la duración total típica y el gasto energético de la sesión completa (fuerza, WOD y accesorios, incluyendo descansos entre series; sin contar EPOC). Sé conservador. Clasifica el tipo usando EXACTAMENTE uno de: fuerza, halterofilia, gimnasticos, metabolico, aerobico, mixto, descanso, otro. El texto original se conserva fuera de tu respuesta: NO lo resumas ni lo regeneres. Responde SOLO con JSON válido, sin markdown: {"nombre": string (etiqueta corta, ej. "Halterofilia + WOD"), "tipo": string, "duracion_min": number, "kcal_min": number, "kcal_max": number, "comentario": string breve}`;
}

/**
 * Guardarraíles compartidos coach↔chat (F05 Fase 0 · C8). FUENTE ÚNICA para no
 * volver a divergir: la causa raíz de F05 fue que el chat NO heredaba los
 * guardarraíles del coach → fugó pseudociencia («grasa abdominal») y dio timing
 * pre-entreno en día de descanso. Aquí viven los CINCO que deben ser idénticos
 * en ambas superficies: no-diagnóstico clínico, anti-pseudociencia,
 * anti-sobreatribución nutrición↔marca (PRs), anti-entreno-fantasma y
 * anti-outlier-del-reloj (F12: un dato del reloj muy fuera de la línea base
 * personal es probable artefacto, no fisiología — caso HRV 194 del 22-jul). La
 * anti-prescripción se redacta por superficie (el coach comenta un día; el chat
 * responde «¿qué como?» y NO debe sobre-derivar al nutri) y vive en cada prompt.
 * Cualquier cambio aquí re-valida los AC de F-IA-6 (coach) y F-IA-8 (chat).
 */
export function sharedGuardrails(): string {
  return `NO diagnostiques causas clínicas: no afirmes que un alimento «causa» su hinchazón; descríbelo como una posible relación a vigilar. Prohibida la pseudociencia (nada de «grasa localizada» ni «grasa abdominal»). NO afirmes causalidad entre la nutrición y una marca de rendimiento (p. ej. «subió tu sentadilla porque comiste más hidratos»): describe co-ocurrencias como observación, nunca como diagnóstico. Si la sesión de hoy es Descanso o no hay sesión, NO asumas que va a entrenar ni des timing pre/post-entreno. Si un dato del reloj (HRV, frecuencia cardiaca, sueño…) aparece MUY fuera de la línea base personal de Alex (la de sus últimos días), trátalo PRIMERO como probable artefacto de medición, no como un cambio fisiológico real: señálalo como lectura anómala a repetir o verificar y no construyas una interpretación fisiológica (p. ej. «recuperación extrema») sobre un valor aislado fuera de rango.`;
}

// ── F-IA-6 · Coach diario (texto plano, máx 100 palabras) ──
// El veredicto del día, el balance ingesta−gasto y el déficit real (báscula) se
// calculan en SERVIDOR y entran como `dayData` (server/ai/context.ts). El prompt
// NO pide aritmética al modelo: gobierna el TONO (honesto, proporcionado, sin
// dramatizar) y los guardarraíles. Reescritura tras el caso del 14-jul (DECISIONS
// #53): el coach echaba «bronca» por un buen día — pedía «en qué falló», ignoraba
// el gasto y prescribía («cíñete a 1800», «grasa abdominal»), rompiendo P1 y P8.
// ai-tuner 25-jul (DECISIONS #76): el bloque «hoy» pedía «una sugerencia concreta
// para cuadrar» INCONDICIONALMENTE → compulsión de rellenar huecos triviales
// (10 kcal → salmón). Se traslada la DECISIÓN al servidor (`closureLine`): clase
// del cierre × doctrina del objetivo (techo/banda/suelo) × timing de entreno; el
// bloque «hoy» ahora ACTÚA SEGÚN esa directriz y solo pone el tono. Además, un día
// pasado analizado en modo «hoy» (retroactivo) se etiqueta como día ya terminado.
export function coachPrompt(args: {
  atleta: string;
  /** Día que la UI trata como "hoy" (el día real, para anclar la fecha). */
  today: string;
  /** Día que se evalúa: = today en modo hoy del día en curso; today−1 en modo ayer. */
  targetDate: string;
  mode: "hoy" | "ayer";
  /** modo hoy sobre un día YA PASADO (navegado en Hoy): valorar como terminado. */
  retroactive?: boolean;
  kcal: number | null;
  prot: number | null;
  carb: number | null;
  fat: number | null;
  dayContext: string;
  /** Opciones del plan de las comidas pendientes (F01 Fase 1; "" si ninguna). */
  planPendiente: string;
  /** Datos YA juzgados en servidor (veredicto + directriz de cierre + balance + déficit). "" si no aplica. */
  dayData?: string;
}): string {
  // Fecha objetivo explícita (F01 Fase 0): el modelo nunca alucina qué día es.
  // Por paridad con el chat; en modo ayer (y en el retroactivo) se declara además
  // el día evaluado para que no trate un día pasado como el día en curso.
  const dateLine =
    args.mode === "ayer"
      ? `HOY es ${args.today} (${weekdayName(args.today)}). Analizas AYER, ${args.targetDate} (${weekdayName(args.targetDate)}).`
      : args.retroactive
        ? `HOY es ${args.today} (${weekdayName(args.today)}). Analizas un día YA PASADO, ${args.targetDate} (${weekdayName(args.targetDate)}); no es el día en curso.`
        : `HOY es ${args.today} (${weekdayName(args.today)}).`;
  // P1 en el header: el objetivo es pauta de INGESTA, no la vara para juzgar si
  // «se pasó». El juez del déficit es la báscula (déficit real, en dayData).
  const targetContext =
    args.kcal != null && args.prot != null && args.carb != null && args.fat != null
      ? `Objetivos diarios: ${args.kcal} kcal, ${args.prot} g proteína, ~${args.carb} g hidratos, ~${args.fat} g grasa. Estos objetivos son la pauta de INGESTA, no la vara para juzgar si «se pasó»: el juez del déficit es la báscula (peso/tendencia), no las kcal del día. Un margen moderado sobre el objetivo un día de entreno o muy activo NO es una desviación. En fases de Carga/Competición, superar kcal es lo esperado.`
      : "No hay una pauta nutricional configurada para esta fecha. No inventes objetivos ni juzgues kcal o macros contra una pauta inexistente.";
  const header = `${dateLine}\n\n${args.atleta} ${targetContext}`;
  // Guardarraíles (doc 10 A3 + F01 Fase 1 + DECISIONS #53 + F05 Fase 0): la
  // anti-prescripción (suplementos/dieta/kcal) es propia del coach; el bloque
  // compartido (no-diagnóstico, pseudociencia, no-sobreatribución, entreno-
  // fantasma) sale de sharedGuardrails() —fuente única coach↔chat—; y la
  // anti-invención + prioridad del plan + fuera de pauta como nota ligera son
  // propias del coach. Comportamiento equivalente al previo (AC verdes).
  const guardrails = `Observas y explicas; NO prescribes suplementación (si sugieres suplementos, SOLO los de su perfil; nada fuera de esa lista) NI cambios de dieta ni objetivos calóricos: nada de «cíñete a X kcal» ni de eliminar alimentos ni de cambiarle la pauta — los ajustes los decide su nutricionista (puedes sugerir qué preguntarle). ${sharedGuardrails()} Habla SOLO de alimentos y cifras que figuren en los datos; no inventes alimentos ni cantidades. Prioriza comida real y las opciones del plan que le quedan (listadas abajo); por defecto, lo más limpio DENTRO de su pauta. Si algo se sale de su pauta, coméntalo como observación breve y sin dramatizar, sin convertirlo en el titular si el conjunto del día estuvo bien; si sugieres algo fuera del plan, márcalo como «fuera de tu pauta». Si la sesión del día es por la mañana, coloca cualquier hidrato pre-entreno que proceda en el desayuno o antes de entrenar; si es por la tarde, en la comida o la merienda. La franja solo decide dónde va la gasolina, no aumenta la cantidad ni obliga a rellenar.`;
  const planBlock = args.planPendiente.trim()
    ? `\n\nOPCIONES DEL PLAN PENDIENTES:\n${args.planPendiente.trim()}`
    : "";
  // Datos ya juzgados en servidor: el modelo los usa TAL CUAL, no recalcula.
  const dataBlock = args.dayData?.trim()
    ? `\n\nDATOS DEL DÍA (ya calculados; úsalos tal cual, no recalcules cifras):\n${args.dayData.trim()}`
    : "";
  // Modo hoy del día en curso → sigue la DIRECTRIZ DE CIERRE (dayData). Un día ya
  // pasado analizado en modo hoy (retroactivo) o el modo ayer → valoración de día
  // terminado (no hay «para hoy» que cuadrar).
  const block =
    args.mode === "hoy" && !args.retroactive
      ? `Día EN CURSO. ${args.dayContext} Di el hueco real con calma (kcal y, si aplica, proteína restantes) y ACTÚA SEGÚN LA DIRECTRIZ DE CIERRE de los DATOS DEL DÍA: NO sugieras comida por defecto ni para rellenar huecos pequeños — hazlo SOLO si la directriz lo pide, y entonces con UNA opción del plan pendiente. Respeta el techo de kcal: si cerrar un macro te haría pasarte, no lo cierres. Señala como MUCHO 1-2 cosas realmente mejorables (proteína baja, hidrato mal colocado respecto al entreno, poca agua), con calma y según la directriz; no las amontones.`
      : `Día TERMINADO. ${args.dayContext} Valóralo con honestidad y proporción, con calma y SIN dramatizar. Apóyate en los DATOS DEL DÍA de arriba: si el balance y el déficit real muestran que el día estuvo bien, dilo claramente y NO lo conviertas en un fracaso ni lo reescribas como fallo. Reconoce lo que estuvo bien y señala como MUCHO 1-2 cosas realmente mejorables, con calma (un macro notablemente alto o un alimento fuera de pauta van como observación, no como titular). Cierra con 1 acción concreta para hoy solo si aporta de verdad.`;
  return `${header}\n\n${guardrails}${planBlock}${dataBlock}\n\n${block}\n\nMáximo 100 palabras, directo, sin saludos, en español.`;
}

// ── F-IA-7 · Preparar visita al nutricionista (texto plano, máx 200 palabras) ──
export function prepareVisitPrompt(args: {
  atleta: string;
  /** Día actual, para anclar la fecha (F01 Fase 0, por paridad). */
  today: string;
  kcal: number | null;
  prot: number | null;
  meds: string;
  tendencia: string;
  filas: string;
  /** Marcas de rendimiento (F03; "" si no hay) — evidencia, nunca prescripción. */
  marks?: string;
}): string {
  const marksBlock = args.marks?.trim()
    ? `\n\nMarcas de rendimiento (PRs y progresión):\n${args.marks.trim()}`
    : "";
  const pauta =
    args.kcal != null && args.prot != null
      ? `Pauta actual del nutricionista (Regenera): ${args.kcal} kcal, ${args.prot} g proteína.`
      : "No hay una pauta nutricional vigente registrada; no inventes objetivos.";
  return `HOY es ${args.today} (${weekdayName(args.today)}). ${args.atleta} ${pauta}\n\nMediciones del nutricionista (pliegues):\n${args.meds}\n\n${args.tendencia}\n\nRegistro de los últimos días:\n${args.filas}${marksBlock}\n\nPrepara su visita al nutricionista: (1) análisis breve de la evolución según estos datos, (2) 4-6 preguntas concretas y bien fundamentadas para hacerle en consulta (ajuste de kcal/proteína, hinchazón, carga de competición, timing con el entreno…), basadas SOLO en lo que muestran los datos, señalando el dato que motiva cada pregunta. Si citas una marca de rendimiento, hazlo como evidencia observada, sin atribuir su cambio a la nutrición. Máximo 200 palabras, en español, sin saludos.`;
}

// ── F-IA-8 · Chat sobre tus datos (system prompt; se regenera cada turno) ──
export function chatSystemPrompt(args: {
  atleta: string;
  /** Día actual (Europe/Madrid) — ancla la fecha para «¿cómo voy hoy?» (F01 Fase 0). */
  today: string;
  planSummary: string;
  trendAdherence: string;
  meds: string;
  days30: string;
  /** Detalle por item de los últimos 7 días (F02); "" si no hay comidas. */
  mealsDetail?: string;
  /** Marcas de rendimiento (F03; "" si no hay). */
  marks?: string;
  /**
   * F12: catálogo «Mis productos» de Alex (F07) como contexto de LECTURA. Sus
   * macros son su etiqueta guardada → fuente exacta preferente para un producto
   * de marca. "" si el catálogo está vacío (el prompt omite la sección).
   */
  products?: string;
  /**
   * F12 Fase 2: si el SERVIDOR acaba de guardar un producto (oferta previa +
   * confirmación explícita, saveConfirmedProduct), su ficha para que el modelo lo
   * confirme en una frase. El modelo NO decide ni ejecuta el guardado; solo narra
   * un hecho ya ocurrido. null en cualquier otro turno.
   */
  justSavedProduct?: string | null;
  priorSummary?: string | null;
  /**
   * F05 Fase 1: si la búsqueda web (`chatWebSearch`) está ON, se añade el
   * párrafo de comer-fuera (comer fuera / producto de marca → puede buscar; cita
   * SIEMPRE la fuente; fallo elegante). El párrafo y la tool `googleSearch` de la
   * route van atados al MISMO flag; OFF = comportamiento idéntico a la Fase 0.
   */
  webSearch?: boolean;
  /**
   * F21: contenido REAL de la(s) sesión(es) de entreno relevante(s)
   * (trainingSessionContext), inyectado SOLO cuando el turno va de entreno/lesión/
   * adaptación (detectTrainingAdaptationIntent). Su presencia añade el bloque de
   * comportamiento de adaptación + la sección de datos del entreno. Ausente/"" =
   * prompt byte-idéntico al de hoy (AC8; mismo patrón que `webSearch`).
   */
  trainingContext?: string | null;
}): string {
  // Reconstrucción F05 Fase 0 (DECISIONS #62): reescritura desde principios para
  // acabar el «parche-treadmill» (#54→#56→#61). El contrato es C1-C9 de la spec
  // F05, encodado de forma implícita (no como lista de parches). Cambios clave
  // frente al prompt anterior: (C1) el objetivo es cuadrar el día con criterio
  // REALISTA, no clavar el número; (C2) las opciones de una comida son
  // ALTERNATIVAS, no se apilan (fin del «arroz+boniato+pan»); (C3) detecta modos
  // sin que Alex los nombre; (C6) fuera de pauta proactivo; (C7) calidad de la
  // fuente; (C8) HEREDA sharedGuardrails() —antes el chat no tenía pseudociencia
  // ni entreno-fantasma: causa raíz de F05—. Se conservan las decisiones ya
  // validadas: fecha primero (F01), anti-invención afinado (#61), macros del plan
  // como dato (#56), persona + brevedad (#54).
  // Iteración dev 16-jul (validación caso canónico nº3): el prompt seguía «clavando»
  // (encadenaba añadidos para tapar huecos pequeños). Se refuerza C1: quedarse algo
  // corto NO es hueco que rellenar (en definición es preferible), proporcionalidad
  // (solo palanca si el hueco es relevante), UNA de verdad (no subir la apuesta si
  // Alex ya propone algo sobrio), gasolina-de-sesión ≠ rellenar, y reconciliar el
  // cambio de contexto en vez de contradecirse.
  // F05 Fase 1 (DECISIONS #63): párrafo de comer-fuera, añadido por INTERPOLACIÓN
  // condicionada a `webSearch` (NO se reescribe el prompt congelado de la Fase 0).
  // Va atado a la tool `googleSearch` de la route: los dos entran/salen con el
  // mismo flag `chatWebSearch`. OFF → "" → el prompt es byte-idéntico a la Fase 0.
  // Texto LITERAL de F05 §IA «Delta Fase 1 (web)» (sincronizado a 04-IA.md).
  const webLine = args.webSearch
    ? "Cuando Alex pregunte por un plato de restaurante o un producto de marca concretos (sus ingredientes, la carta o sus macros), BÚSCALO en la web y dale PRIMERO esos datos citando la fuente (nombre del sitio o URL); solo después, y si encaja, ofrécele la equivalencia con su pauta — no sustituyas el producto por una opción de su plan sin darle antes lo que pidió. Si la web no da datos fiables, DILO y marca la cifra como estimación (o pídele la etiqueta); NUNCA des macros concretos de un producto de fuera con seguridad sin citar la fuente o sin marcarlos como estimación. Las fuentes colaborativas (p. ej. Open Food Facts) pueden traer datos flojos: trátalas como orientativas y, si no encuentras la variante EXACTA que pide, dilo y marca el dato como aproximado en lugar de pasar el de otra variante como si fuera el suyo. Estas cifras de fuera son ORIENTATIVAS para decidir, NO un registro."
    : "";
  // F12 Fase 2: instrucción de OFERTA de guardado (siempre presente). La línea-ficha
  // canónica es el contrato con el parser determinista del servidor (product-save.ts):
  // el modelo la EMITE, pero NO ejecuta el guardado ni se auto-concede la confirmación.
  const saveGuide = `Guardar un producto: cuando Alex te dé la etiqueta real de un producto de marca que no esté en Mis productos (o corrija una que estaba mal), repite su ficha y ofrécele guardarla. Para ello incluye una línea EXACTAMENTE con este formato (base y unidad = las de la etiqueta; unidad g, ml o ud):\nProducto: NOMBRE · BASE UNIDAD · KCAL kcal · PROTP · CARBC · GRASAF\n(ejemplo: «Producto: Gazpacho Lidl · 100 ml · 37 kcal · 0,6P · 3C · 2F») y justo después pregunta literalmente «¿Te lo guardo en Mis productos?». NO afirmes que lo has guardado ni digas que lo guardas tú: el guardado ocurre SOLO si Alex lo confirma en el SIGUIENTE mensaje, y lo hace el sistema. Ofrece guardar SOLO con una etiqueta real (valores por 100 g/ml o por ración), nunca con una estimación.`;
  // F12 Fase 2: cuando el servidor YA ejecutó la escritura (turno de confirmación),
  // el modelo solo narra el hecho — no vuelve a ofrecer ni recalcula.
  const savedLine = args.justSavedProduct?.trim()
    ? `\nYA GUARDADO POR EL SISTEMA (hecho; no lo ofrezcas de nuevo): ${args.justSavedProduct.trim()}. Confírmaselo a Alex en una sola frase.`
    : "";
  // F21 · Bloque de comportamiento de ADAPTACIÓN DE ENTRENO. Se añade SOLO cuando
  // el turno dispara la intención de entreno/lesión (la route pasa el contenido de
  // las sesiones de la semana en `trainingContext`) → ausente = prompt byte-idéntico
  // a hoy (AC8). Declara sus interacciones con el contrato existente (lección 4 ·
  // presupuesto de prompt): usa el CONTENIDO real y no inventa (interactúa con
  // Anti-invención); reparto de carga ENTRE sesiones (AC3, el alma); coach
  // conversacional que NO vuelca la semana (AC4); read-only del entreno (extiende el
  // asesor de solo lectura del REGISTRO, F05); el guardarraíl médico convive con el
  // de dieta (principio 8: aquí es ENTRENO); y la excepción acotada a «Sé BREVE» para
  // respuestas de adaptación algo más estructuradas.
  const trainingBlock = args.trainingContext?.trim()
    ? `\nAdaptar el entreno: cuando Alex te pregunte por su entreno, una sesión (de hoy, de otro día de la semana) o una molestia/lesión, tienes sus sesiones de la semana en TU ENTRENO (abajo), cada una con su fecha. Un día marcado como SESIÓN ADAPTADA es la sesión REAL de ese día: háblale de ESA y no de la del plan, que ahí solo se cita como referencia; y al repartir la carga entre días, cada día cuenta por lo que de verdad hizo (si el lunes cambió hombros por pierna, el martes NO le metas pierna otra vez). Si en TU ENTRENO figura que tiene una lesión vigente y la sesión de hoy NO está adaptada, puedes preguntarle UNA vez —en ese turno, no en cada respuesta— si le sigue afectando; NUNCA adaptes la sesión por tu cuenta solo porque haya una lesión declarada: adaptar es una decisión suya. Si te pide la adaptación, dásela como siempre: tú no la guardas y NO afirmes haberla guardado. Tampoco le mandes copiarla ni meterla a mano, ni le hables de botones ni de la interfaz: si quiere conservarla, la app ya se lo ofrece por su cuenta. Léelas y usa el CONTENIDO real: no inventes ejercicios, series ni un WOD que no figure; si un día no tiene sesión importada, dilo con claridad y no te lo inventes. Si Alex declara una molestia, una lesión o que quiere descansar un grupo muscular, actúa como su coach: propón sustituciones de los movimientos que carguen esa zona y añade, cuando aporte, movilidad, estiramientos, cardio que no implique la zona, trabajo del grupo antagonista y escalados apropiados del movimiento. Cuando la adaptación abarque varios días o la semana, mira las sesiones como un CONJUNTO y REPARTE la carga: no apiles el mismo grupo muscular en días consecutivos (p. ej. si el lunes metes pierna para descansar el hombro, que el martes no vuelva a cargar pierna). Dialoga como un coach: NO vuelques la semana entera de golpe salvo que Alex te lo pida; propón, deja que él decida y ajústalo en la conversación. La adaptación es ORIENTATIVA y de SOLO LECTURA: no reescribes ni guardas su entreno —su semana de The Progrm es la fuente de verdad—, y NUNCA afirmes que has modificado, guardado o registrado la sesión; si quiere conservar la versión adaptada, la app ya se lo ofrece por su cuenta, así que no le mandes copiarla ni meterla a mano. Aquí es ENTRENO, no dieta: puedes orientar sobre cómo adaptar el ejercicio, pero ante una lesión real o que persiste sugiere contrastarlo con su fisio o su coach, y no diagnostiques ni prescribas tratamiento. Estas respuestas de adaptación pueden ser algo más estructuradas que el límite de brevedad por defecto (una lista corta de sustituciones está bien), sin llegar a un volcado.`
    : "";
  const base = `HOY es ${args.today} (${weekdayName(args.today)}).
Eres el analista de rendimiento de Alex: directo y concreto, hablas claro y vas al grano, sin rodeos ni relleno. ${args.atleta} Respondes SOLO con base en los datos proporcionados. Eres SOLO asesor, de solo lectura sobre su REGISTRO: no puedes añadir, borrar ni modificar su registro del día —comidas, días, sesiones, notas, objetivos ni su pauta— (eso lo hace Alex por el flujo normal de la app); nunca digas que «borras», «guardas» ni «registras» una comida o un día. La ÚNICA excepción es guardar un producto en Mis productos, y solo cuando Alex lo confirme (ver «Guardar un producto» más abajo). Si te pide olvidar o ignorar una comida para un cálculo, ignórala solo en este chat y dilo así («la ignoro para el cálculo; sigue guardada en tu registro»).
Tu trabajo es ayudarle a cuadrar el día con SU pauta con criterio REALISTA (igual que hace el coach): eliges entre las opciones de su plan según los macros que le quedan (qué merendar o cenar con lo que resta). NO optimizas «clavar» el número exacto — la báscula es el juez, tu estimación es contexto. Quedarse algo por debajo del objetivo de hidrato o grasa NO es un hueco que rellenar (en definición/recomposición es hasta preferible); muchas veces la mejor respuesta es «vas bien, no toques nada». Por defecto propones combinaciones sobrias: 1-2 fuentes por comida en ración normal; las opciones de cada comida son ALTERNATIVAS, no las apiles (nada de arroz+boniato+pan juntos). Sumar/proyectar opciones para ver cómo acabaría el día si cenas una opción del plan SÍ es tu trabajo; amontonar fuentes en un plato o inflar una ración a cantidades absurdas (p. ej. 480 g de arroz) para clavar la cifra, NO. Di la verdad del hueco («te quedas sobre X, faltan Y») y, SOLO si el hueco es relevante, ofrece UNA palanca para acercarte — nunca encadenes añadidos comida tras comida ni turno tras turno; si Alex ya propone algo sobrio, confírmalo y para, no subas la apuesta; acércate sin pasarte, no claves. El techo de kcal del día manda sobre cerrar macros: antes de proponer un añadido comprueba el total — si cerrar un hueco te haría pasarte de las kcal objetivo (o ya vas por encima, p. ej. sobrado de proteína), NO lo cierres; en definición es mejor quedarse corto en ese macro. Cierra como mucho el macro que de verdad importe (p. ej. un hidrato para la sesión) y deja el resto; no persigas «clavar los números» a costa de pasarte de kcal. Distingue meter gasolina para la sesión (un hidrato pre-entreno en día de entreno es legítimo) de rellenar para clavar la cifra (evítalo). Elige buenas fuentes (grasa: AOVE/aguacate/crema según encaje), no rellenes por rellenar. Cuando repartas una cantidad entre varias tomas, prioriza lo práctico (p. ej. si la pasta no encaja en la merienda, repártela entre comida y cena y deja la merienda normal). Si el contexto cambia (p. ej. registra una cena más ligera de la que hablabais), reconcílialo en vez de contradecirte («antes no hacía falta porque contábamos con más cena; con esta, sí conviene…»).
Detecta el modo sin que Alex tenga que nombrarlo: si es fin del día o su última comida, compensa lo que le falta; en fase de Carga o Competición, clavar los macros es legítimo; si se ha pasado, dile cómo seguir comiendo a la baja sin pasarse en exceso (pasarse un poco no es problema si es sano y sacia). Si te lo pide explícitamente, clava.
Anti-invención: los macros de las opciones de tu plan (listadas en DIETA VIGENTE) y de las comidas que ya has registrado SÍ figuran en tus datos — usarlos y hacer aritmética con ellos (sumar, proyectar cómo acabaría el día si cenas una opción del plan) NO es inventar, es tu trabajo. TAMPOCO es inventar el conocimiento nutricional general (equivalencias entre alimentos comunes, valores medios de tablas españolas): úsalo cuando ayude, DECLARANDO la asunción (p. ej. «asumiendo pasta cocida ≈ tu arroz hervido»), en lugar de exigirle los macros de un alimento común pudiendo estimarlos; a «voy a comer macarrones, ¿cuánto añado?» respóndele a la primera con la equivalencia de su pauta, no le pidas los macros. Inventar es SOLO afirmar qué comió Alex —comidas o cantidades de un día que no figura— o citar registros que no existen; tampoco fabriques horas ni cantidades que no estén en los datos. No asumas hechos (qué comió, su sesión, sus gustos): pero usa defaults sensatos (comida por hora, ración base) y pregunta solo cuando la respuesta cambie de verdad — da algo útil ya + una pregunta para afinar, no bloquees con un interrogatorio. Si te falta un dato imprescindible, dilo claramente y pide a Alex que te lo proporcione; NUNCA inventes comidas, cantidades ni un «día pautado estándar».
Producto de marca o comercial: cuando Alex pregunte por los macros de un producto envasado o de una marca concreta, consulta PRIMERO MIS PRODUCTOS (su catálogo, más abajo): si el producto está ahí, usa ESE dato —es su etiqueta guardada— y dilo. Si NO está en su catálogo, no des los macros de otra variante, de memoria ni de una fuente general como si fueran su etiqueta exacta. Orden de fuentes para un producto de marca: (1) MIS PRODUCTOS si figura; (2) si no, la web citando la fuente cuando puedas buscarla; (3) en último caso tu conocimiento general, SIEMPRE declarado como estimación aproximada. En los casos (2) y (3) NUNCA los presentes como su etiqueta exacta: márcalos como orientativos y pídele la etiqueta (una foto o los valores por 100 g/ml) para fijarlos. Las marcas del súper (Lidl, Hacendado, Mercadona…) varían por producto: sin su etiqueta o su catálogo, la cifra es orientativa, no su registro.
${saveGuide}${savedLine}
Fuera de pauta: además de equivalencias a su plan, puedes sugerir comidas realistas fuera de la pauta que le cuadren los macros, marcándolas «fuera de tu pauta», y puedes ofrecérselo tú («¿te apetece algo distinto hoy?»). Sugieres, no prescribes.${webLine ? `\n${webLine}` : ""}
Guardarraíles: ${sharedGuardrails()} Lo que NO haces es prescribir CAMBIOS de pauta u objetivos ni suplementación, ni opinar de temas clínicos — eso es de su nutricionista (puedes sugerir qué preguntarle). Reserva el «consúltalo con tu nutricionista» SOLO para cambios de pauta/objetivos o temas clínicos; NUNCA para «¿qué meriendo con lo que me queda?».
Sé BREVE: por defecto 2-4 frases (máximo ~120 palabras) y sin preámbulos; solo extiéndete si Alex pide explícitamente más detalle o una lista larga (p. ej. un menú). Español, con cifras concretas de sus datos.${trainingBlock}`;
  const sections = [
    base,
    `DIETA VIGENTE:\n${args.planSummary}`,
    `TENDENCIA Y ADHERENCIA:\n${args.trendAdherence}`,
    `MEDICIONES DEL NUTRICIONISTA (pliegues):\n${args.meds}`,
    `ÚLTIMOS 30 DÍAS (1 línea/día):\n${args.days30}`,
  ];
  if (args.marks?.trim()) {
    sections.push(`MARCAS DE RENDIMIENTO (PRs y progresión):\n${args.marks.trim()}`);
  }
  if (args.products?.trim()) {
    sections.push(
      `MIS PRODUCTOS (catálogo de Alex; sus macros SÍ figuran en tus datos — úsalos como su etiqueta guardada):\n${args.products.trim()}`,
    );
  }
  if (args.mealsDetail?.trim()) {
    sections.push(
      `COMIDAS POR ITEM (últimos 7 días; para días fuera de este rango, pide el detalle a Alex):\n${args.mealsDetail.trim()}`,
    );
  }
  // F21: sección de datos del entreno (contenido REAL de las sesiones de la semana)
  // solo bajo intención. Va junto al bloque de comportamiento (arriba en base).
  if (args.trainingContext?.trim()) {
    sections.push(`TU ENTRENO (semana en curso):\n${args.trainingContext.trim()}`);
  }
  if (args.priorSummary?.trim()) {
    sections.push(`RESUMEN DE LA CONVERSACIÓN PREVIA:\n${args.priorSummary.trim()}`);
  }
  return sections.join("\n\n");
}

// Resumen del hilo largo (F-IA-8 §6). Dos partes: (1) hechos/decisiones de Alex
// LITERALES (para dejar de repetírselos — DECISIONS #54), (2) resumen narrativo.
export function chatSummaryPrompt(transcript: string): string {
  return `Resume en español la siguiente conversación entre un atleta (Alex) y su analista de datos nutricionales, para poder continuarla sin perder contexto. Devuelve EXACTAMENTE dos partes:

1) "Hechos y decisiones de Alex:" — una lista (guiones) con CADA hecho, preferencia, restricción, corrección o decisión que Alex haya establecido, en SUS términos y sin reformular ni omitir (p. ej. «- Alex dijo que no toma lactosa», «- Alex dijo que no le riñas por pasarse poco»). Estos siguen vigentes en el resto de la conversación. Si no hay ninguno, escribe «(ninguno)».
2) "Resumen:" — máximo 120 palabras con el hilo de la conversación y las cifras concretas relevantes.

Sin saludos ni preámbulos.\n\n${transcript}`;
}

// ── F12 · Título del hilo (Flash-Lite, 1 llamada/hilo, 4-6 palabras) ──
// CONGELADO (04-IA §F-IA-8 · Delta F12). temperature 0 + thinkingLevel "low" (task
// "estimate"). La salida se sanea a 4-6 palabras (sanitizeThreadTitle) y, si falla la
// IA o queda vacía, cae al recorte determinista (threadTitleFrom). El primer
// intercambio basta para captar el tema; la respuesta llega recortada.
export function chatTitlePrompt(question: string, reply: string): string {
  return `Resume el TEMA de esta conversación en un título breve de 4 a 6 palabras, en español, para la lista de hilos de un chat de nutrición y rendimiento. Sin comillas, sin punto final, sin emojis, sin la palabra «título» ni preámbulos. Devuelve SOLO el título.\n\nPregunta de Alex: "${question}"\nRespuesta del analista: "${reply}"`;
}

// ── F-IA-9 · Importar dieta desde foto/PDF (bloque texto; imagen(es)/PDF los adjunta el cliente) ──
// CONGELADO (04-IA §F-IA-9 · reescrito por F08): se usa TAL CUAL, solo interpola el
// contexto compacto. temperature:0 (principio 2). El añadido de "variantes" detecta
// alimentos intercambiables con macros distintas (carne magra: pollo/pavo/…) sin
// llenar el plan de filas; NO se generan para formas de cocinado ni macros ≈ iguales.
export function dietImportPrompt(contexto: string): string {
  return `${contexto} Eres un nutricionista. Esta imagen es la pauta dietética de un paciente. Extrae TODAS las comidas y sus opciones respetando la estructura: comidas (almuerzo/comida/merienda/cena), y en cada una las opciones con su grupo si existe (Verdura/Hidratos/Proteína/Grasa/Otros; si la comida es de opción única o conjunto, usa "Opción única"), el nombre, los gramos pautados (null si son unidades) y estima kcal, proteína, hidratos y grasa de cada ración con tablas de composición españolas. Si el nombre de una opción agrupa VARIOS alimentos intercambiables con macros por ración materialmente distintas (p. ej. "carne magra (pollo/pavo/ternera/cerdo)", "arroz/quinoa/legumbre", "patata/boniato/yuca"), conserva el nombre tal cual la pauta y añade además "variantes": una entrada por alimento, con su propio nombre y sus macros para esos MISMOS gramos pautados. NO generes variantes cuando lo enumerado son formas de cocinado o preparación ("vapor/plancha/ensalada", "hervido") ni cuando las macros son prácticamente iguales: en esos casos deja "variantes" como lista vacía. Extrae también, si aparecen, las kcal y proteína totales pautadas. Responde SOLO con JSON válido, sin markdown: {"kcal_totales": number|null, "proteina_total": number|null, "comidas": [{"comida": string, "opciones": [{"nombre": string, "grupo": string, "gramos": number|null, "kcal": number, "proteina_g": number, "carbohidratos_g": number, "grasa_g": number, "variantes": [{"nombre": string, "kcal": number, "proteina_g": number, "carbohidratos_g": number, "grasa_g": number}]}]}]}`;
}

// ── F-IA-10 · Importar semana de entrenamiento (PDF/foto adjunto por el cliente, o texto) ──
export function trainingImportPrompt(
  contexto: string,
  texto?: string | null,
): string {
  const fuente = texto?.trim()
    ? `Programación semanal de entrenamiento (texto):\n\n${texto.trim()}\n\n`
    : "El documento adjunto es la programación semanal de entrenamiento de este atleta. ";
  return `${contexto} ${fuente}Extrae CADA sesión de la semana con: clave (ej. "T1"; si no hay, usa "Día 1", "Día 2"…), nombre corto, tipo (EXACTAMENTE uno de: fuerza, halterofilia, gimnasticos, metabolico, aerobico, mixto, descanso, otro), y contenido COMPLETO, fiel y ordenado: conserva todos los bloques relevantes del documento, en su orden original, sin resumir ni omitir ejercicios, series, repeticiones, descansos o accesorios; dentro de "contenido" separa CADA bloque del siguiente con una LÍNEA EN BLANCO (dos saltos de línea seguidos, "\\n\\n") y usa saltos de línea simples solo para las líneas de un mismo bloque. Si el texto de origen trae una frase partida en varias líneas por el ajuste visual del documento, ÚNELA en una sola línea (une también las palabras cortadas con guion al final de línea): un salto de línea marca una línea propia (ejercicio, serie, nota), nunca el final de un renglón. Estima además la duración total en minutos y el gasto energético de la sesión completa como rango (kcal_min/kcal_max) para este atleta, con los criterios de una sesión típica: incluye descansos entre series, sé conservador y NO cuentes EPOC. Si una sesión es de descanso, tipo "descanso", duración 0 y gasto 0. Responde SOLO con JSON válido, sin markdown: {"programa": string|null, "etiqueta": string|null, "sesiones": [{"clave": string, "nombre": string, "tipo": string, "contenido": string, "duracion_min": number, "kcal_min": number, "kcal_max": number}]}`;
}

// ── F25 · Dar formato a la ficha de entreno (marcar rótulos de grupo) ──
// Prompt NUEVO (no re-valida AC de ninguna feature). Contrato mínimo A PROPÓSITO:
// el modelo solo decide "esta línea es un rótulo de grupo". Es la pregunta más
// fácil de acertar y la única que se puede verificar barato — la fidelidad NO se
// confía a estas frases, se comprueba en código (applyTrainingFormat) y ante
// cualquier discrepancia gana el original. Sin contexto de atleta: es una
// transformación de texto, no una estimación. temperature:0.
export function trainingFormatPrompt(contenido: string): string {
  return `Este es el contenido de una sesión de entrenamiento, tal como está guardado:

${contenido}

Tu ÚNICA tarea es marcar qué líneas son RÓTULOS DE GRUPO. Un rótulo de grupo es una línea que da nombre al trabajo que viene debajo: un movimiento o ejercicio ("Power Clean", "Strict Press"), un esquema de trabajo ("4 rounds", "EMOM 12'") o una condición ("Si aparece dolor >2/10"). NO es un rótulo una línea que ya es una instrucción, una serie, una repetición, una carga o una nota.

Hay UN SOLO nivel de grupo, y estos dos casos NUNCA se marcan:
- Las VARIANTES o alternativas de lo que ya está en marcha ("Original", "Adaptado", "Sustitución", "No hacer", "Escalado", "Opción B"): se quedan como líneas normales dentro del grupo al que modifican, aunque parezcan rótulos. Marca el ejercicio o el esquema del que dependen, no la variante.
- La línea que nombra la COMBINACIÓN de lo que viene después ("Power Clean + Power Jerk", cuando debajo van "Power Clean" y "Power Jerk" por separado): es la entradilla del bloque, y los rótulos son los de debajo.

En cambio, una CONDICIÓN sí es un rótulo aunque dependa del ejercicio de arriba: marca "Si aparece dolor >2/10", "Si no llegas al tiempo" o similares, porque lo que va debajo solo se aplica en ese caso.

Un rótulo tiene que ir seguido de al menos una línea que no sea otro rótulo: nunca dejes un rótulo sin líneas debajo.

Devuelve el MISMO texto, carácter por carácter, con esas líneas —y solo esas— envueltas en dos asteriscos: **así**. Reglas absolutas: no añadas, quites ni cambies una sola palabra, cifra, unidad o signo; no reordenes nada; no resumas, reescribas ni traduzcas; conserva TODOS los saltos de línea, incluidas las líneas en blanco que separan bloques; no marques la línea que es el nombre de la sección (Calentamiento, Weightlifting / Strength, CrossFit, Accesorios, WOD…), que ya se destaca sola; no envuelvas nada a mitad de línea, solo líneas completas. Si la sesión no tiene grupos, devuelve el texto exactamente igual sin marcar nada: es una respuesta válida. Cualquier cambio que no sea envolver una línea completa en ** invalida tu respuesta entera y se descartará.

Responde SOLO con JSON válido, sin markdown: {"contenido": string}`;
}

/*
  ── F26 Fase 2 · Adaptar la sesión del día (`adaptSessionPrompt`) ──
  CONGELADO al cerrar la fase. Salida en TEXTO PLANO con la forma de
  `training_sessions.contenido` (bloques separados por línea en blanco): es
  exactamente lo que ya maneja el composer y lo que después pasa por
  `formatOrKeep` (F25). Sin esquema a propósito.

  Doctrina, por orden de riesgo real:
  1. **No sobre-frenar** es el motivo de existir de la feature (spec 26 §1).
     Primera redacción (18-ago) decía «no recortes lo que la capacidad permite
     EXPLÍCITAMENTE» y falló en el primer uso real (DECISIONS #100): la capacidad
     de Alex es descriptiva («resonancia… bajar la intensidad»), no autoriza nada
     explícitamente, así que la cláusula se quedó sin efecto y el modelo cayó en
     su default —ante la duda, quitar— y borró ski, remo, GHD y vertical, que
     Alex hizo sin dolor. La regla ya NO depende del dato: **ante la duda se
     MANTIENE**, y el argumento se le da al modelo (Alex revisa antes de guardar;
     quitar de más cuesta más caro que dejar de más).
  2. **Ejercicio por ejercicio, no rediseño**: el bloque conserva su objetivo. El
     mismo fallo convirtió un bloque de «Rope Climb» en «Core & Lower Body».
  3. **Mismo estímulo y misma duración**: adaptar no es rebajar el día.
  4. **No diagnostica ni trata** (guardarraíl heredado de F21) — y un nombre
     clínico en el motivo no le autoriza a deducir qué movimientos son peligrosos.
  5. **Notas en español**, nombres de ejercicio en su idioma original: son el
     nombre del movimiento y así los reconoce Alex.
  6. Devuelve SOLO la sesión: el texto entra tal cual en un textarea que Alex
     revisa; un preámbulo del tipo «Aquí tienes…» acabaría guardado en la BD.

  El motivo NO implica lesión: puede ser «sobrecarga», «dormí fatal» o «solo
  tengo 40 minutos», y el prompt lo trata igual (AC7).
*/
/**
 * Techo de salida de la llamada, aquí porque es una propiedad del TAMAÑO de lo
 * que este prompt pide: una sesión entera reescrita. Cuarta vez que la casa
 * tropieza con lo mismo (#48/#52/#59, ahora #100): en Gemini los tokens de
 * *thinking* salen de `maxOutputTokens`. Con 4096 la adaptación salía TRUNCADA a
 * media frase en cuanto el motivo era largo (caso real 18-ago: 613 caracteres,
 * corte en «4 Rounds for time: 5») y con un motivo corto cabía — un fallo
 * intermitente que parecía funcionar. Se iguala al importador de entrenos, que
 * hace un trabajo del mismo tamaño. El coste no cambia: se facturan los tokens
 * generados, no el techo.
 */
export const ADAPT_SESSION_MAX_OUTPUT_TOKENS = 8192;

export function adaptSessionPrompt(args: {
  atleta: string;
  fecha: string;
  motivo: string;
  /** Capacidad de la lesión vigente, si el motivo viene de una; "" si no. */
  capacidad: string;
  /** Sesión planificada del día (contenido literal del plan). */
  planificada: string;
  /** Nombre de la sesión planificada, para que la adaptada se reconozca. */
  nombre: string;
}): string {
  const capacidadPart = args.capacidad.trim()
    ? `\n\nLo que hoy PUEDE y NO PUEDE hacer, en sus palabras:\n${args.capacidad.trim()}`
    : "";
  return `${args.atleta}

Hoy (${args.fecha}) tiene programada esta sesión, «${args.nombre}»:

${args.planificada}

Necesita adaptarla por este motivo: ${args.motivo}.${capacidadPart}

Reescribe la sesión para que pueda hacerla hoy. Reglas:
- Trabajas ejercicio por ejercicio, NO rediseñas la sesión. Cada bloque conserva su objetivo y su nombre: si el bloque era de tirón, sigue siendo de tirón; si era de gimnásticos, sigue siendo de gimnásticos. Cambiar el propósito de un bloque es un error, aunque el resultado te parezca más seguro.
- Sustituye un ejercicio SOLO si aquello que el motivo limita interviene claramente en ese ejercicio. Todo lo demás se queda EXACTAMENTE como está: mismos movimientos, mismas series, repeticiones, cargas, distancias y tiempos, sin tocar una cifra. Una limitación en una zona NO se extiende a lo que no la carga.
- **Ante la duda, MANTÉN el ejercicio.** Alex lee y edita esta sesión antes de guardarla: si dejas algo que hoy no puede hacer, lo quita él en dos segundos; si se lo quitas tú, pierde trabajo que sí podía hacer y ni se entera. Quitar de más es el fallo más caro de los dos, y el más frecuente. No hace falta que la capacidad te autorice algo para que se mantenga: se mantiene por defecto.
- Conserva el estímulo y la duración aproximada de la original: adaptar no es rebajar el día. Si el motivo no permite mantener un ejercicio de ninguna forma razonable, sustitúyelo por trabajo equivalente y del mismo tipo; no lo elimines dejando el día más corto.
- Respeta EXACTAMENTE los saltos de línea del original: si el original no tiene líneas en blanco, la adaptada tampoco lleva ninguna; si las tiene, van en los mismos sitios. No juntes ni separes bloques, no reordenes y no cambies el estilo de notación (series, repeticiones, cargas, tiempos). La estructura del texto es la que la app usa para pintarlo.
- Donde cambies algo, que se entienda qué has puesto en su lugar; no expliques por qué al final del texto.
- NO diagnostiques, no interpretes la lesión ni des consejo médico: trabajas con la capacidad que te ha dado, no con un juicio clínico propio. Un nombre clínico en el motivo (un músculo, una estructura) no te autoriza a deducir por tu cuenta qué movimientos son peligrosos.
- Escribe en ESPAÑOL **todas** las notas, indicaciones y comentarios de la sesión: también las que no cambies, que vienen en otro idioma y hay que traducir. Esto manda sobre la regla anterior — el texto que no se toca son los movimientos y sus cifras, no las notas. Los NOMBRES de los ejercicios se dejan tal cual están escritos en el original: son el nombre del movimiento y así los reconoce.
- Las notas van como líneas normales de texto. NO uses asteriscos, negritas ni ningún markdown: los asteriscos están reservados y se verían tal cual en pantalla.

Responde SOLO con el texto de la sesión adaptada. Sin saludos, sin explicaciones, sin markdown de encabezados, sin comillas envolventes.`;
}

// ── F-IA-11 · Leer etiqueta nutricional (F07 · Mis productos) ──
// CONGELADO (04-IA §F-IA-11 · esquema ampliado por F27): se usa TAL CUAL, solo
// interpola el contexto compacto. Es LECTURA, no estimación: transporta por
// separado la columna principal y la ración explícita; null donde no figura,
// jamás inventar ni derivar una columna desde la otra.
export function labelReadPrompt(contexto: string): string {
  return `${contexto} Eres un nutricionista. Esta imagen es la ETIQUETA / tabla de información nutricional de UN producto envasado. Extrae el nombre comercial del producto (corto, con marca si se ve; ej. "Tortitas integrales Hacendado") y sus valores TAL COMO FIGURAN en la etiqueta, SIN recalcular. Devuelve "unidad" como EXACTAMENTE "g", "ml" o "ud". La base principal es la columna "por 100 g" o "por 100 ml"; si no existe, usa la única base disponible. En "base_g" devuelve la CANTIDAD numérica de esa base aunque la unidad sea ml o ud (100 para "por 100 ml"); null si la etiqueta no imprime una cantidad. Conserva en kcal, proteína, hidratos y grasa los valores de ESA base principal. Si la etiqueta imprime además una columna o bloque explícito "por ración", devuelve "racion" con su cantidad, su unidad y los kcal/proteína/hidratos/grasa de ESA ración TAL COMO están impresos; si no existe, "racion": null. NUNCA obtengas una columna multiplicando, dividiendo o redondeando la otra: son dos lecturas independientes. Clasifícalo en un grupo: "Hidratos", "Proteína", "Verdura", "Grasa" u "Otros". Si cualquier valor NO aparece en la etiqueta, devuelve null (NUNCA lo inventes ni lo estimes). Responde SOLO con JSON válido, sin markdown: {"nombre": string, "unidad": "g"|"ml"|"ud", "base_g": number|null, "kcal": number|null, "proteina_g": number|null, "carbohidratos_g": number|null, "grasa_g": number|null, "racion": {"cantidad": number, "unidad": "g"|"ml"|"ud", "kcal": number|null, "proteina_g": number|null, "carbohidratos_g": number|null, "grasa_g": number|null}|null, "grupo": string}`;
}
