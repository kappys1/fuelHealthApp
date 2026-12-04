import { readFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { normalizeImageForModel } from "./image";

// HEIC real con códec HEVC (como las del iPhone), generada con `sips` en macOS.
const HEVC_HEIC = readFileSync(join(__dirname, "__fixtures__", "hevc-48x64.heic"));

describe("normalizeImageForModel · HEIC que sharp no decodifica (F28)", () => {
  it("sharp prebuilt no trae HEVC: si un día lo trae, este test avisa para simplificar", async () => {
    await expect(sharp(HEVC_HEIC).jpeg().toBuffer()).rejects.toThrow();
  });

  it("deja pasar la HEIC original a Gemini (la acepta nativa) en vez de fallar", async () => {
    const base64 = HEVC_HEIC.toString("base64");
    await expect(
      normalizeImageForModel({ base64, mediaType: "image/heic" }),
    ).resolves.toEqual({ base64, mediaType: "image/heic" });
  });

  it("un JPEG pasa intacto", async () => {
    const jpeg = await sharp({
      create: { width: 4, height: 4, channels: 3, background: "#c00" },
    })
      .jpeg()
      .toBuffer();
    const img = { base64: jpeg.toString("base64"), mediaType: "image/jpeg" };
    await expect(normalizeImageForModel(img)).resolves.toEqual(img);
  });

  it("mantiene el límite de 8 MB", async () => {
    const big = Buffer.alloc(8 * 1024 * 1024 + 1).toString("base64");
    await expect(
      normalizeImageForModel({ base64: big, mediaType: "image/heic" }),
    ).rejects.toThrow(/8 MB/);
  });
});
