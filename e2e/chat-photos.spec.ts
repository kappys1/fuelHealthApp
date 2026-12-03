import { expect, type Request, test } from "@playwright/test";

/*
  F28 · Varias fotos en el Chat. /api/ai/chat se MOCKEA: no escribe en BD ni llama a
  la IA (solo lee la lista de hilos), así que corre sin E2E_ALLOW_WRITES. Verifica el
  contrato que sale del navegador: selección múltiple con tope 4, quitar una foto
  concreta, images[] en orden y el reintento con TODAS las fotos y el mismo turnId.
  Los AC 🖐 (gesto real en el iPhone, respuestas de la IA) los valida Alex en móvil.
*/

// JPEG 2×2 válido (el resize por canvas del cliente necesita decodificarlo).
const JPEG_B64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD+/iiiigD/2Q==";

const photo = (name: string) => ({
  name,
  mimeType: "image/jpeg",
  buffer: Buffer.from(JPEG_B64, "base64"),
});

interface ChatBody {
  message: string;
  turnId: string;
  images?: { base64: string; mediaType: string }[];
  image?: unknown;
}

test.describe("Chat · varias fotos (F28)", () => {
  test("selecciona hasta 4, quita una concreta, envía images[] y reintenta con todas", async ({
    page,
  }) => {
    const bodies: ChatBody[] = [];
    let calls = 0;
    await page.route("**/api/ai/chat", async (route) => {
      bodies.push((route.request() as Request).postDataJSON() as ChatBody);
      calls += 1;
      if (calls === 1) {
        // Primer intento: error visible con mensaje y status.
        await route.fulfill({
          status: 502,
          contentType: "application/json",
          body: JSON.stringify({ error: "Fallo simulado del proveedor" }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "text/plain; charset=utf-8",
        body: "Es el plato 2 del menú: 640 kcal leídas del menú.",
      });
    });

    await page.goto("/chat", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Nueva conversación" }).first().click();

    const picker = page.locator('input[type="file"][accept*="image"]');
    await expect(picker).toHaveAttribute("multiple", "");
    await expect(picker).not.toHaveAttribute("capture", /.*/);

    // 5 de golpe → se quedan las 4 primeras y aviso inline.
    await picker.setInputFiles(["a", "b", "c", "d", "e"].map((n) => photo(`${n}.jpg`)));
    const thumbs = page.getByRole("list", { name: "Fotos adjuntas" }).getByRole("listitem");
    await expect(thumbs).toHaveCount(4);
    await expect(page.getByRole("alert").filter({ hasText: "Máximo 4 fotos" })).toBeVisible();
    await expect(page.getByText("4 fotos adjuntas")).toBeVisible();

    // Quitar la 2ª deja las otras 3 y retira el aviso.
    await page.getByRole("button", { name: "Quitar la foto 2" }).click();
    await expect(thumbs).toHaveCount(3);
    await expect(page.getByRole("alert").filter({ hasText: "Máximo 4 fotos" })).toHaveCount(0);

    // Envío con pregunta → falla con error visible (mensaje + status).
    await page.getByPlaceholder("Pregunta opcional sobre las fotos…").fill("¿Cuál es mi plato?");
    await page.getByRole("button", { name: "Enviar" }).click();
    await expect(page.getByText(/Fallo simulado del proveedor \(502\)/).first()).toBeVisible();

    // Marcador local en plural, nunca bytes.
    await expect(page.getByText("📷 3 fotos adjuntas")).toBeVisible();

    const first = bodies[0];
    expect(first.image).toBeUndefined();
    expect(first.images).toHaveLength(3);
    expect(first.images?.every((img) => img.mediaType === "image/jpeg")).toBe(true);
    expect(first.message).toBe("¿Cuál es mi plato?");

    // Reintento: mismas 3 fotos, mismo turnId.
    await page.getByRole("button", { name: /Reintentar/ }).click();
    await expect(page.getByText("640 kcal leídas del menú")).toBeVisible();
    const second = bodies[1];
    expect(second.turnId).toBe(first.turnId);
    expect(second.images).toEqual(first.images);
    expect(second.message).toBe(first.message);

    // Tras la respuesta, las miniaturas se vacían (efímeras).
    await expect(thumbs).toHaveCount(0);
  });
});
