import { describe, expect, it } from "vitest";
import { CHAT_IMAGES_MAX_TOTAL_CHARS } from "./chat-turn";
import { photoRequestErrorMessage, photoRequestSchema } from "./photo-request";

const b64 = (t: string) => Buffer.from(t).toString("base64");
const base = {
  imageBase64: b64("plato"),
  mediaType: "image/jpeg",
  meal: "comida",
  note: null,
  date: "2026-12-10",
};
const menu = { base64: b64("menú del comedor"), mediaType: "image/jpeg" };

describe("photoRequestSchema · F29", () => {
  it("sin menú, el cuerpo de siempre sigue siendo válido", () => {
    const parsed = photoRequestSchema.safeParse(base);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.menu).toBeUndefined();
  });

  it("acepta el menú opcional (también HEIC)", () => {
    expect(photoRequestSchema.safeParse({ ...base, menu }).success).toBe(true);
    expect(
      photoRequestSchema.safeParse({ ...base, menu: { ...menu, mediaType: "image/heic" } })
        .success,
    ).toBe(true);
  });

  it("rechaza un menú con MIME no permitido o base64 roto, con mensaje visible", () => {
    const pdf = photoRequestSchema.safeParse({
      ...base,
      menu: { ...menu, mediaType: "application/pdf" },
    });
    expect(pdf.success).toBe(false);
    expect(photoRequestErrorMessage(pdf.error!)).toBe(
      "El formato de imagen no está permitido.",
    );
    expect(
      photoRequestSchema.safeParse({ ...base, menu: { ...menu, base64: "no !!" } }).success,
    ).toBe(false);
  });

  it("rechaza plato + menú por encima del tope total, con mensaje visible", () => {
    const half = "A".repeat(CHAT_IMAGES_MAX_TOTAL_CHARS / 2 + 4);
    const parsed = photoRequestSchema.safeParse({
      ...base,
      imageBase64: half,
      menu: { ...menu, base64: half },
    });
    expect(parsed.success).toBe(false);
    expect(photoRequestErrorMessage(parsed.error!)).toMatch(/tamaño total/);
  });

  it("el tope queda por debajo de los 4,5 MB de Vercel", () => {
    expect(CHAT_IMAGES_MAX_TOTAL_CHARS).toBeLessThan(4.5 * 1000 * 1000);
  });
});
