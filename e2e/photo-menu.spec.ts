import { expect, test } from "@playwright/test";

/*
  F29 · Foto de Hoy con el menú del comedor. /api/ai/photo se MOCKEA y el test NO
  añade la comida: no escribe en BD ni llama a la IA, así que corre sin
  E2E_ALLOW_WRITES. Verifica el contrato que sale del navegador (plato en
  imageBase64 + menú en `menu`) y que el menú no se sube a /api/photos.
*/

const JPEG_B64 =
  "/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD+/iiiigD/2Q==";

const file = (name: string) => ({
  name,
  mimeType: "image/jpeg",
  buffer: Buffer.from(JPEG_B64, "base64"),
});

test.describe("Foto de Hoy con menú (F29)", () => {
  test("manda plato + menú, lee los valores y no sube el menú", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    let uploads = 0;
    await page.route("**/api/ai/photo", async (route) => {
      bodies.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            { nombre: "Pescado del día", gramos: 180, kcal: 210, proteina_g: 38, carbohidratos_g: 0, grasa_g: 6 },
          ],
          es_etiqueta: false,
          producto: null,
          encaja_plan: true,
          comentario: "Corresponde a «Pescado del día» del menú: valores leídos.",
        }),
      });
    });
    await page.route("**/api/photos", async (route) => {
      uploads += 1;
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });

    await page.goto("/hoy", { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.title()).toMatch(/· Fuelboard$/);
    await page.getByRole("button", { name: /Añadir comida/ }).click();
    await page.getByRole("button", { name: "Foto" }).click();

    await page.locator('input[type="file"][accept*="image"]').first().setInputFiles(file("plato.jpg"));
    const addMenu = page.getByRole("button", { name: "Foto del menú (opcional)" });
    await expect(addMenu).toBeVisible();
    await page.getByLabel("Seleccionar la foto del menú").setInputFiles(file("menu.jpg"));
    await expect(page.getByText("Menú del comedor")).toBeVisible();

    // Quitar y volver a poner el menú.
    await page.getByRole("button", { name: "Quitar la foto del menú" }).click();
    await expect(addMenu).toBeVisible();
    await page.getByLabel("Seleccionar la foto del menú").setInputFiles(file("menu.jpg"));

    await page.getByRole("button", { name: "Analizar plato y menú" }).click();
    await expect(page.getByText("valores leídos")).toBeVisible();

    expect(bodies).toHaveLength(1);
    const body = bodies[0] as { imageBase64: string; menu?: { base64: string; mediaType: string } };
    expect(body.imageBase64.length).toBeGreaterThan(0);
    expect(body.menu?.mediaType).toBe("image/jpeg");
    expect(body.menu?.base64.length).toBeGreaterThan(0);
    // No se ha añadido nada: no hay subida a Blob (y el menú nunca se sube).
    expect(uploads).toBe(0);
  });

  test("sin menú, el cuerpo es el de siempre", async ({ page }) => {
    const bodies: Record<string, unknown>[] = [];
    await page.route("**/api/ai/photo", async (route) => {
      bodies.push(route.request().postDataJSON());
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ items: [], es_etiqueta: false, producto: null, encaja_plan: null, comentario: "ok" }),
      });
    });
    await page.goto("/hoy", { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.title()).toMatch(/· Fuelboard$/);
    await page.getByRole("button", { name: /Añadir comida/ }).click();
    await page.getByRole("button", { name: "Foto" }).click();
    await page.locator('input[type="file"][accept*="image"]').first().setInputFiles(file("plato.jpg"));
    await page.getByRole("button", { name: "Analizar foto" }).click();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).not.toHaveProperty("menu");
  });
});
