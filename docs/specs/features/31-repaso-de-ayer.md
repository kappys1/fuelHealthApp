# F31 · Repaso de ayer (en el check-in matinal, solo lo que falta)

**Estado**: **aprobada** (Alex, 2026-12-12, conversación del perfil personal) · **Tamaño**: feature (2 fases)
**Fecha**: 2026-12-12 · **Origen**: estudio del perfil personal (`analysis/perfil/`, 12-dic).
**Absorbe la Fase 1 de F24** (captura de hinchazón por ayer en el matinal) con sus reglas intactas.
**Portar a FuelBoard**: sí — fila nueva en `FuelBoard/docs/03-EQUIVALENCIAS.md` al cerrar.

## Motivación (casos reales)

El estudio del 12-dic encontró patrones que **no puede explicar por falta de contexto**:

1. **Los días flexibles son el 25 % de los días y el 68 % de lo que Alex se pasa**, pero el
   marcador solo dice *que* fue flexible, no *por qué*. Alex: *«si es un cumpleaños, si es
   porque me da la gana, o porque he desayunado fuera después de entrenar, que son casi todos
   los flexibles del sábado por la mañana»*.
2. **Entre semana sale de la pauta en la cena de jueves y viernes, con más pasos.** Parecen
   días fuera de casa, pero la app solo puede adivinarlo por los pasos. Alex: va a la oficina
   *«como mucho martes, jueves y viernes… hubo lunes que sí»*. No hay forma de saberlo.
3. **No hay carga de entreno.** 71 días sin etiqueta de sesión, aunque Alex entrena de lunes
   a sábado. Las kcal activas del reloj han bajado un 30 % con los mismos pasos y no se puede
   saber si es menos intensidad o el reloj. Alex quiere llegar a *«saber si en función de la
   comida y el descanso voy a rendir bien»*: eso necesita **la sensación del entreno**, día a
   día, durante semanas.
4. **La hinchazón está parada desde el 26-nov.** F24 ya lo diagnosticó (9-ago): *«no tengo un
   momento»*. El aviso de las 21h no funciona como momento. **El check-in matinal sí**: Alex
   se pesa a diario.

## Principio de diseño

**«La app nunca pregunta lo que puede saber»** (09 §5). El repaso no es un formulario: es una
lista de **huecos** de ayer, calculada con **reglas deterministas** (sin IA), y cada hueco es
**un paso de un toque**. Si ayer no tiene huecos, el repaso **no aparece**.

## Alcance

### Fase 1 · El repaso

Al terminar los pasos de hoy del check-in matinal (peso → cómo amaneces → [lesión] → sesión),
aparecen, **solo si faltan**, hasta cuatro pasos sobre **ayer**, en este orden:

1. **¿Cómo acabaste el entreno de ayer?** — si ayer era día de entreno según las franjas de
   Ajustes (`mañana|tarde`, no `descanso`) **y** no tiene sensación guardada. Cinco botones:
   **Reventado · Cansado · Normal · Bien · A tope** (1–5) + «No entrené». «No entrené» guarda
   `Descanso` como sesión **solo si** ayer no tenía sesión.
2. **¿Dónde pasaste el día?** — si ayer no tiene contexto. **Oficina · Casa · Viaje · Otro**.
   Un toque, avance automático.
3. **¿Por qué fue flexible la {comida}?** — un paso por cada momento flexible **real** de
   ayer (con entradas, GLOSARIO «Comida flexible») sin motivo. **Evento / cumpleaños · Plan
   social · Me apetecía · Desayuno post-entreno · Competición**. Debajo, un interruptor
   opcional **«Hubo alcohol»**. Sugerencia visible: almuerzo flexible de sábado → «Desayuno
   post-entreno» preseleccionado (09 §5: default visible y cambiable de un toque).
4. **¿Cómo te sentó ayer?** — la pregunta de F24 Fase 1, **con sus reglas literales**:
   «Ninguna» → `days.bloat = 'ninguna'` en ayer (día evaluado, **sin** episodio); Leve /
   Moderada / Alta → **episodio en diferido** en ayer, hora aproximada de la noche,
   `aproximado = true`. **Anti-doble-pregunta**: si ayer ya está evaluado, no se pregunta.

Reglas comunes:

- **Cada paso es saltable** («Ahora no») y **guarda al tocar** (09 §5). Saltar no vuelve a
  preguntar ese día.
- **Solo ayer.** No se arrastran huecos de anteayer: el repaso es un ritual, no una deuda.
- **El motivo y la sensación también se pueden poner en el momento**: el motivo, en el
  marcador flexible de Hoy; la sensación, en la ficha de entreno del día. El repaso es la
  **red**, no el único camino (mismo patrón que F24: matinal = red, 21h = dato mejor).
- **La pregunta de las 21h se queda** como está.

### Fase 2 · Que se use

- **Contexto de IA** (líneas precalculadas en `server/ai/context.ts`, sin tocar `prompts.ts`):
  - Coach/Chat: sensación del entreno de ayer y contexto del día cuando existen.
  - Resumen de 7 días del Chat: motivos de flexibles agregados (p. ej. «3 flexibles: 2
    desayuno post-entreno, 1 plan social; alcohol 1»).
  - Todo *gated*: sin datos, el contexto queda byte-idéntico.
- **Export / restore** transportan los campos nuevos.
- **Perfil** (`analysis/perfil/generar.py`): lee los campos nuevos (motivo de flexible,
  contexto, sensación) en cuanto haya muestra. Es un script, no código de la app.

## NO-alcance

- **Notificaciones push.** El momento ya existe (el pesaje). Push en PWA iOS = infraestructura
  nueva sin un caso que lo exija. Si el repaso no se completa en 3–4 semanas, se reabre.
- **IA para decidir qué preguntar.** Los huecos son reglas simples y deterministas: gratis,
  sin latencia y siempre iguales. «Dato > diseño > prompt > modelo».
- **Correlaciones automáticas** (sensación ↔ comida ↔ sueño). Eso es el perfil (C), con muestra
  suficiente. F24 ya fijó «cero correlaciones» para la hinchazón.
- **Predicción de rendimiento** («¿voy a rendir?»). Necesita 6–8 semanas de sensaciones;
  queda en HANDOFF §B3.
- **El descriptivo de hinchazón (F24 Fase 2) y la captura desde el Chat (F24 Fase 3)**: siguen
  en F24, sin cambios.

## Momento de uso

**Check-in matinal**, a diario (09 §1 y §5). Coste típico: **2–3 toques extra**; el peor caso
(día de entreno + contexto + 2 flexibles + hinchazón) son 5.

## Datos

**Migración aditiva** (0023, o la siguiente libre):

- `days.session_feel smallint null` (1–5, check).
- `days.context text null` check in (`oficina`, `casa`, `viaje`, `otro`).
- `flexible_meals.reason text null` check in (`evento`, `social`, `antojo`, `post_entreno`, `competicion`).
- `flexible_meals.alcohol boolean null`.
- `bloat_events.aproximado boolean not null default false` — **la migración de F24 Fase 1**.
- **Export/restore** (`backup.ts` + test): los cinco campos. **`migrate:poc`**: no aplica.

Desmarcar un flexible borra su fila y con ella su motivo (comportamiento actual: el marcador
es la fila). Aceptado: si se desmarca, deja de haber flexible que explicar.

## Flujo

`CheckinMatinal` (`src/components/hoy/checkins.tsx`) gana una función pura
`yesterdayGaps(payloadAyer, franjas) → Gap[]` (testeada, en `src/lib/` o `server/analytics/`)
y renderiza un paso por hueco tras «Sesión de hoy». El payload del matinal necesita el día de
ayer (entradas, marcadores, sesión, bloat, eventos). Paso de un toque, botones grandes, avance
automático, mismo estilo que los pasos actuales. **No se añade ninguna tarjeta a Hoy** (09 §6).

## IA

Sin prompt nuevo; solo líneas de contexto (Fase 2). Sin cambio de modelo ni de coste.

## Impacto en Coach / Chat / Visita

- **Coach**: sensación de ayer en la lectura del día (si existe).
- **Chat**: sensación, contexto y motivos de flexibles agregados en el resumen de 7 días.
- **Visita**: los motivos de los flexibles del periodo («¿por qué me salgo de la pauta?» es
  una pregunta natural para la consulta).

## AC

1. 🖐 Un lunes, tras el pesaje, el paso de entreno aparece **solo si el domingo es día de
   entreno** en las franjas de Ajustes. Con el domingo en `descanso`, no aparece.
2. 🖐 Si ayer tuvo una cena flexible sin motivo, aparece «¿Por qué fue flexible la cena?» y se
   responde en un toque.
3. 🖐 Un almuerzo flexible de sábado viene con «Desayuno post-entreno» preseleccionado.
4. Si ayer no tiene huecos, el repaso no aparece y el matinal termina como hoy (test de `yesterdayGaps`).
5. Un flexible **previsto** (momento marcado sin entradas) no genera paso (test).
6. Reglas de F24 intactas: «Ninguna» no crea episodio; Leve/Moderada/Alta crean episodio en
   ayer con `aproximado = true`; si ayer ya estaba evaluado, no se pregunta (tests).
7. «No entrené» guarda `Descanso` solo si ayer no tenía sesión; nunca sobrescribe una sesión (test).
8. Saltar un paso guarda lo ya respondido y no vuelve a preguntar ese día (test).
9. 🖐 El matinal típico (pesaje + 2–3 pasos de ayer) se completa en < 25 s con un pulgar.
10. Export → restore conserva los cinco campos (test en `backup.test.ts`).
11. (Fase 2) Sin datos nuevos, el contexto de Coach/Chat queda byte-idéntico (test).
12. Regresión: `pnpm typecheck && pnpm test` en verde; migración sin pérdidas.

## Riesgos / decisiones discutibles

- **Rompe el «≤15 s» del matinal (09 §5/§7).** Se acepta conscientemente: el presupuesto pasa
  a ≤25 s **en el caso típico**, a cambio de no tener otro momento. Mitigación: solo huecos,
  todo saltable, nunca deuda de días anteriores. Si en 3 semanas Alex lo salta casi siempre,
  se recorta (primero el contexto, que es el menos valioso).
- **Motivos cerrados.** Cinco motivos + alcohol cubren lo que Alex describió. Un «Otro» con
  texto libre abriría la puerta a datos que nadie lee. Si aparece un motivo recurrente que no
  encaja, se añade.
- **Alcohol como interruptor y no como cantidad.** Para el perfil basta con sí/no. Cantidades =
  fricción + falsa precisión (principio 2).

## Fases

1. Repaso (migración + `yesterdayGaps` + pasos en el matinal + motivo/sensación editables en el
   momento + export/restore).
2. Contexto de IA *gated* + lectura en el script del perfil.
