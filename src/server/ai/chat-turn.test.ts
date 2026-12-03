import { describe, expect, it } from "vitest";
import {
  CHAT_MAX_IMAGES,
  CHAT_PHOTO_MARKER,
  chatImageTurnText,
  chatPhotoMarker,
  persistedChatUserText,
} from "@/lib/chat-turn";
import {
  CHAT_DEDUP_WINDOW_MS,
  CHAT_IMAGE_MAX_BYTES,
  CHAT_IMAGES_MAX_TOTAL_CHARS,
  chatRequestErrorMessage,
  type ChatTurnSnapshot,
  buildChatModelMessages,
  chatRequestSchema,
  findPendingDuplicate,
} from "./chat-turn";

const image = {
  base64: Buffer.from("imagen efímera").toString("base64"),
  mediaType: "image/jpeg",
};

describe("chatRequestSchema · F05 Fase 2", () => {
  it("acepta texto, foto + pregunta y solo foto", () => {
    expect(chatRequestSchema.safeParse({ message: "¿Cómo encaja?" }).success).toBe(
      true,
    );
    expect(
      chatRequestSchema.safeParse({ message: "¿Cómo encaja?", image }).success,
    ).toBe(true);
    expect(chatRequestSchema.safeParse({ message: "", image }).success).toBe(true);
  });

  it("rechaza un turno sin texto ni foto", () => {
    expect(chatRequestSchema.safeParse({ message: "" }).success).toBe(false);
    expect(chatRequestSchema.safeParse({ message: "   " }).success).toBe(false);
  });

  it.each(["application/pdf", "image/svg+xml", "text/plain"])(
    "rechaza el MIME no permitido %s",
    (mediaType) => {
      expect(
        chatRequestSchema.safeParse({ message: "", image: { ...image, mediaType } })
          .success,
      ).toBe(false);
    },
  );

  it("rechaza base64 malformado", () => {
    expect(
      chatRequestSchema.safeParse({
        message: "",
        image: { ...image, base64: "esto no es base64 !!" },
      }).success,
    ).toBe(false);
  });

  it("rechaza más de 8 MB antes de persistir", () => {
    const oversized = Buffer.alloc(CHAT_IMAGE_MAX_BYTES + 1).toString("base64");
    expect(
      chatRequestSchema.safeParse({
        message: "",
        image: { ...image, base64: oversized },
      }).success,
    ).toBe(false);
  });

  it("acepta una imagen exactamente en el límite de 8 MB", () => {
    const atLimit = Buffer.alloc(CHAT_IMAGE_MAX_BYTES).toString("base64");
    expect(
      chatRequestSchema.safeParse({
        message: "",
        image: { ...image, base64: atLimit },
      }).success,
    ).toBe(true);
  });
});

describe("turno multimodal efímero", () => {
  const history = [
    {
      role: "user" as const,
      content: "Una pregunta anterior",
      turnId: "turno-anterior",
    },
    {
      role: "assistant" as const,
      content: "Una respuesta anterior",
      turnId: "turno-anterior",
    },
    {
      role: "user" as const,
      content: `${CHAT_PHOTO_MARKER}\n¿Qué opción elegirías?`,
      turnId: "turno-actual",
    },
  ];

  it("convierte solo el usuario del turno actual a file + text", () => {
    const messages = buildChatModelMessages(
      history,
      "turno-actual",
      [image],
      "¿Qué opción elegirías?",
    );

    expect(messages.slice(0, 2)).toEqual([
      { role: "user", content: "Una pregunta anterior" },
      { role: "assistant", content: "Una respuesta anterior" },
    ]);
    expect(messages[2]).toEqual({
      role: "user",
      content: [
        {
          type: "file",
          mediaType: "image/jpeg",
          data: image.base64,
        },
        {
          type: "text",
          text: chatImageTurnText("¿Qué opción elegirías?"),
        },
      ],
    });
  });

  it("mantiene byte-funcionalmente el historial si no hay foto", () => {
    expect(
      buildChatModelMessages(history, "turno-actual", [], "texto ignorado"),
    ).toEqual(history.map(({ role, content }) => ({ role, content })));
  });

  it("persiste solo marcador y pregunta, nunca imagen ni instrucción interna", () => {
    const persisted = persistedChatUserText("¿Qué opción elegirías?", 1);
    expect(persisted).toBe(`${CHAT_PHOTO_MARKER}\n¿Qué opción elegirías?`);
    expect(persisted).not.toContain(image.base64);
    expect(persisted).not.toContain("carta");
    expect(persistedChatUserText("", 1)).toBe(CHAT_PHOTO_MARKER);
  });

  it("no altera el texto persistido cuando no hay foto", () => {
    expect(persistedChatUserText("  texto con espacios  ", 0)).toBe(
      "  texto con espacios  ",
    );
  });
});

// ── F28 · varias fotos en el Chat (DECISIONS #106, amplía #74) ──
describe("chatRequestSchema · F28 images[]", () => {
  const img = (text: string) => ({
    base64: Buffer.from(text).toString("base64"),
    mediaType: "image/jpeg",
  });
  const four = [img("plato"), img("menú 1"), img("menú 2"), img("postre")];

  it("acepta de 1 a 4 fotos, solas o con pregunta, y las normaliza a images[]", () => {
    for (let n = 1; n <= CHAT_MAX_IMAGES; n++) {
      const parsed = chatRequestSchema.safeParse({
        message: n % 2 ? "" : "¿Cuál es mi plato?",
        images: four.slice(0, n),
      });
      expect(parsed.success).toBe(true);
      expect(parsed.data?.images).toEqual(four.slice(0, n));
    }
  });

  it("sigue aceptando `image` suelto (PWA en caché) y lo convierte en images[1]", () => {
    const parsed = chatRequestSchema.safeParse({ message: "", image });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.images).toEqual([image]);
  });

  it("sin fotos, images es [] y el texto sigue funcionando", () => {
    const parsed = chatRequestSchema.safeParse({ message: "Hola" });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.images).toEqual([]);
  });

  it("rechaza 0 fotos y más de 4, con mensaje visible", () => {
    const empty = chatRequestSchema.safeParse({ message: "hola", images: [] });
    expect(empty.success).toBe(false);
    const five = chatRequestSchema.safeParse({
      message: "",
      images: [...four, img("sobra")],
    });
    expect(five.success).toBe(false);
    expect(chatRequestErrorMessage(five.error!)).toBe(
      "Máximo 4 fotos por mensaje.",
    );
  });

  it("rechaza mandar a la vez `image` e `images`", () => {
    expect(
      chatRequestSchema.safeParse({ message: "", image, images: [image] }).success,
    ).toBe(false);
  });

  it("valida cada foto (MIME y base64) igual que una sola", () => {
    expect(
      chatRequestSchema.safeParse({
        message: "",
        images: [image, { ...image, mediaType: "application/pdf" }],
      }).success,
    ).toBe(false);
    expect(
      chatRequestSchema.safeParse({
        message: "",
        images: [image, { ...image, base64: "no es base64 !!" }],
      }).success,
    ).toBe(false);
  });

  it("el tope total queda por debajo del límite de 4,5 MB de Vercel", () => {
    expect(CHAT_IMAGES_MAX_TOTAL_CHARS).toBeLessThan(4.5 * 1000 * 1000);
  });

  it("rechaza un cuerpo por encima del tope total con mensaje visible", () => {
    // Cada foto por separado es válida; la suma no.
    const chunk = Buffer.alloc(
      Math.ceil(((CHAT_IMAGES_MAX_TOTAL_CHARS / 2) * 3) / 4) + 3,
    ).toString("base64");
    const parsed = chatRequestSchema.safeParse({
      message: "",
      images: [
        { ...image, base64: chunk },
        { ...image, base64: chunk },
      ],
    });
    expect(parsed.success).toBe(false);
    expect(chatRequestErrorMessage(parsed.error!)).toMatch(/tamaño total/);
  });

  it("acepta fotos cuyo total queda justo por debajo del tope", () => {
    const chunk = Buffer.alloc(
      Math.floor(((CHAT_IMAGES_MAX_TOTAL_CHARS / 4) * 3) / 4) - 3,
    ).toString("base64");
    expect(
      chatRequestSchema.safeParse({
        message: "",
        images: [1, 2, 3, 4].map(() => ({ ...image, base64: chunk })),
      }).success,
    ).toBe(true);
  });
});

describe("marcador persistente · F28", () => {
  it("singular con 1 (idéntico a #74) y plural con N", () => {
    expect(chatPhotoMarker(1)).toBe(CHAT_PHOTO_MARKER);
    expect(chatPhotoMarker(1)).toBe("📷 Foto adjunta");
    expect(chatPhotoMarker(2)).toBe("📷 2 fotos adjuntas");
    expect(chatPhotoMarker(4)).toBe("📷 4 fotos adjuntas");
  });

  it("persiste solo marcador + pregunta: ninguna imagen llega al texto guardado", () => {
    const imgs = ["plato", "menú"].map((t) => Buffer.from(t).toString("base64"));
    const persisted = persistedChatUserText("¿Cuál de la carta es?", imgs.length);
    expect(persisted).toBe("📷 2 fotos adjuntas\n¿Cuál de la carta es?");
    for (const b64 of imgs) expect(persisted).not.toContain(b64);
    expect(persistedChatUserText("  ", 3)).toBe("📷 3 fotos adjuntas");
  });
});

describe("chatImageTurnText · F28", () => {
  // Texto exacto de #74 (validado en móvil el 2026-07-25): con UNA foto no cambia ni un byte.
  const SINGLE_74 =
    "Hay una foto efímera adjunta en ESTE turno. Analízala solo para asesorar, aplicando la pauta, los objetivos y el consumo del día incluidos en tu contexto. Detecta si es una carta de restaurante, un plato servido o una etiqueta de producto: si es una carta, lee las opciones y recomienda las que mejor encajan; si es un plato, identifica los componentes y estima kcal y macros como RANGOS con supuestos visibles, nunca con falsa precisión sobre cantidades; si es una etiqueta, lee valores, ingredientes y ración y valora el encaje. Si algo no se ve o no puede inferirse con fiabilidad, declara la incertidumbre y pide el dato o una foto mejor. Es SOLO asesoramiento: no registres, crees, edites ni borres comidas y no ofrezcas una acción de registro. ";

  it("con 1 foto es byte a byte la instrucción de #74 (AC 5)", () => {
    expect(chatImageTurnText("¿Encaja?", 1)).toBe(
      `${SINGLE_74}Responde prioritariamente a esta pregunta de Alex: ¿Encaja?`,
    );
    expect(chatImageTurnText("", 1)).toBe(
      `${SINGLE_74}Alex no añadió una pregunta: detecta el tipo de imagen y ofrece el análisis útil correspondiente.`,
    );
    expect(chatImageTurnText("¿Encaja?")).toBe(chatImageTurnText("¿Encaja?", 1));
  });

  it("con varias fotos va en plural, cuenta las fotos y trae la regla de cruce", () => {
    const text = chatImageTurnText("", 2);
    expect(text).toContain("2 fotos efímeras");
    expect(text).not.toContain("Hay una foto efímera");
    // Regla de cruce plato + menú/etiqueta → valores LEÍDOS + correspondencia declarada.
    expect(text).toMatch(/plato/);
    expect(text).toMatch(/menú/);
    expect(text).toMatch(/LEÍDOS/);
    expect(text).toMatch(/correspondencia/);
    expect(text).toMatch(/ración/);
    // Plato fuera del menú → lo dice y estima rangos como siempre (#74).
    expect(text).toMatch(/no aparece/);
    expect(text).toMatch(/RANGOS/);
  });

  it("con varias fotos sigue siendo solo asesoramiento (AC 6)", () => {
    const text = chatImageTurnText("¿Qué plato es?", 3);
    expect(text).toContain(
      "Es SOLO asesoramiento: no registres, crees, edites ni borres comidas y no ofrezcas una acción de registro.",
    );
    expect(text).toContain("Responde prioritariamente a esta pregunta de Alex: ¿Qué plato es?");
  });
});

describe("turno multimodal con varias fotos · F28", () => {
  const history = [
    { role: "user" as const, content: "📷 2 fotos adjuntas", turnId: "t-anterior" },
    { role: "assistant" as const, content: "Respuesta", turnId: "t-anterior" },
    { role: "user" as const, content: "📷 2 fotos adjuntas\n¿Cuál es?", turnId: "t-actual" },
  ];
  const plato = { base64: Buffer.from("plato").toString("base64"), mediaType: "image/jpeg" };
  const menu = { base64: Buffer.from("menú").toString("base64"), mediaType: "image/png" };

  it("monta N partes file en orden seguidas del texto, solo en el turno actual", () => {
    const messages = buildChatModelMessages(history, "t-actual", [plato, menu], "¿Cuál es?");
    // Los turnos anteriores siguen siendo texto: nunca reenvían imágenes.
    expect(messages.slice(0, 2)).toEqual([
      { role: "user", content: "📷 2 fotos adjuntas" },
      { role: "assistant", content: "Respuesta" },
    ]);
    expect(messages[2]).toEqual({
      role: "user",
      content: [
        { type: "file", mediaType: "image/jpeg", data: plato.base64 },
        { type: "file", mediaType: "image/png", data: menu.base64 },
        { type: "text", text: chatImageTurnText("¿Cuál es?", 2) },
      ],
    });
  });
});

// ── F12 Fase 4 · dedup del doble envío (AC9, repro del 21-jul) ──
describe("findPendingDuplicate · un segundo envío idéntico con la primera pendiente", () => {
  const now = 1_000_000_000_000;
  const mk = (
    turnId: string,
    userContent: string,
    assistantContent: string | null,
    ageMs = 5_000,
  ): ChatTurnSnapshot => ({
    turnId,
    userContent,
    assistantContent,
    createdAtMs: now - ageMs,
  });

  it("repro 21-jul: texto idéntico, mismo hilo, primera respuesta pendiente → dedup al turno en curso", () => {
    const turns = [mk("A", "Como verías si cierro el día así?", "")]; // placeholder pendiente
    expect(
      findPendingDuplicate(turns, "Como verías si cierro el día así?", now),
    ).toBe("A");
  });

  it("turno sin fila de asistente todavía (aún más pendiente) → dedup", () => {
    const turns = [mk("A", "misma pregunta", null)];
    expect(findPendingDuplicate(turns, "misma pregunta", now)).toBe("A");
  });

  it("opuesto canónico: si la primera respuesta ya está COMPLETA, repetir está permitido", () => {
    const turns = [mk("A", "misma pregunta", "Respuesta completa.")];
    expect(findPendingDuplicate(turns, "misma pregunta", now)).toBeNull();
  });

  it("texto distinto no se deduplica", () => {
    const turns = [mk("A", "una pregunta", "")];
    expect(findPendingDuplicate(turns, "otra pregunta", now)).toBeNull();
  });

  it("un turno pendiente antiguo (fuera de ventana) se da por abandonado → permite reenviar", () => {
    const turns = [mk("A", "misma pregunta", "", CHAT_DEDUP_WINDOW_MS + 1)];
    expect(findPendingDuplicate(turns, "misma pregunta", now)).toBeNull();
  });

  it("prioriza el turno más reciente: pendiente reciente tras uno completo antiguo → dedup", () => {
    const turns = [
      mk("A", "misma pregunta", "Respuesta antigua.", 120_000),
      mk("B", "misma pregunta", "", 3_000),
    ];
    expect(findPendingDuplicate(turns, "misma pregunta", now)).toBe("B");
  });
});
