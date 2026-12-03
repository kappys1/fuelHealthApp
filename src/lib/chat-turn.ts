export const CHAT_PHOTO_MARKER = "📷 Foto adjunta";

/** F28 (DECISIONS #106): tope de fotos por turno del Chat. */
export const CHAT_MAX_IMAGES = 4;

/** Marcador persistente: singular con 1 (idéntico a #74), «📷 N fotos adjuntas» con N. */
export function chatPhotoMarker(count: number): string {
  return count === 1 ? CHAT_PHOTO_MARKER : `📷 ${count} fotos adjuntas`;
}

export interface ChatImagePayload {
  /** Base64 sin prefijo data-url. */
  base64: string;
  mediaType: string;
}

/**
 * Texto visible y persistente del usuario. Los bytes y la instrucción interna de
 * visión nunca entran en el historial.
 */
export function persistedChatUserText(
  question: string,
  imageCount: number,
): string {
  if (imageCount <= 0) return question;
  const marker = chatPhotoMarker(imageCount);
  const cleanQuestion = question.trim();
  return cleanQuestion ? `${marker}\n${cleanQuestion}` : marker;
}

const ADVICE_ONLY =
  "Es SOLO asesoramiento: no registres, crees, edites ni borres comidas y no ofrezcas una acción de registro.";

/**
 * Instrucción privada del turno multimodal (F05 Fase 2, DECISIONS #74; F28, #106).
 * No forma parte del prompt global congelado ni se persiste.
 *
 * Con UNA foto el texto es byte a byte el de #74 (validado en móvil el 2026-07-25;
 * AC 5 de F28 = regresión). Con varias va en plural y añade la regla de cruce plato +
 * menú/etiqueta: leer > estimar (principio 2). Redacción CONGELADA tras validar los
 * casos canónicos 3, 4 y 5 de F28: no se «mejora» sin repetir esas pruebas.
 */
export function chatImageTurnText(question: string, count = 1): string {
  const cleanQuestion = question.trim();

  if (count <= 1) {
    const request = cleanQuestion
      ? `Responde prioritariamente a esta pregunta de Alex: ${cleanQuestion}`
      : "Alex no añadió una pregunta: detecta el tipo de imagen y ofrece el análisis útil correspondiente.";

    return `Hay una foto efímera adjunta en ESTE turno. Analízala solo para asesorar, aplicando la pauta, los objetivos y el consumo del día incluidos en tu contexto. Detecta si es una carta de restaurante, un plato servido o una etiqueta de producto: si es una carta, lee las opciones y recomienda las que mejor encajan; si es un plato, identifica los componentes y estima kcal y macros como RANGOS con supuestos visibles, nunca con falsa precisión sobre cantidades; si es una etiqueta, lee valores, ingredientes y ración y valora el encaje. Si algo no se ve o no puede inferirse con fiabilidad, declara la incertidumbre y pide el dato o una foto mejor. ${ADVICE_ONLY} ${request}`;
  }

  const request = cleanQuestion
    ? `Responde prioritariamente a esta pregunta de Alex: ${cleanQuestion}`
    : "Alex no añadió una pregunta: detecta el tipo de cada imagen y ofrece el análisis útil correspondiente.";

  return `Hay ${count} fotos efímeras adjuntas en ESTE turno. Analízalas en conjunto solo para asesorar, aplicando la pauta, los objetivos y el consumo del día incluidos en tu contexto. Detecta qué es cada una: una carta o menú, un plato servido o una etiqueta de producto. Si entre ellas hay un plato y una carta, menú o etiqueta que declara kcal o macros, primero identifica el plato en ese menú y usa los valores LEÍDOS, no una estimación: di qué correspondencia asumes entre el plato de la foto y la línea del menú y avisa si la ración servida parece distinta de la declarada. Si el plato no aparece en el menú, o el menú no declara valores, dilo y estima kcal y macros como RANGOS con supuestos visibles, nunca con falsa precisión sobre cantidades; estima solo lo que no venga declarado. Si solo hay cartas, lee las opciones y recomienda las que mejor encajan; si solo hay etiquetas, lee valores, ingredientes y ración y valora el encaje. Si algo no se ve o no puede inferirse con fiabilidad, declara la incertidumbre y pide el dato o una foto mejor. ${ADVICE_ONLY} ${request}`;
}
