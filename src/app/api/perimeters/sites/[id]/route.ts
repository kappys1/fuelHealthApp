import { badRequest, ensureAuth, parseBody, serverError } from "@/lib/api";
import { retry } from "@/lib/retry";
import { measureSitePatchZ } from "@/lib/schemas";
import { updateMeasureSite } from "@/server/db/queries/perimeters";

// F30 · renombrar / activar / desactivar un punto. No hay DELETE: un punto con
// mediciones nunca se borra, se desactiva y su historial se queda.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const unauth = await ensureAuth();
  if (unauth) return unauth;
  const { id: idParam } = await params;
  const id = Number(idParam);
  if (!Number.isInteger(id) || id <= 0) return badRequest("Id inválido.");
  const parsed = await parseBody(request, measureSitePatchZ);
  if ("error" in parsed) return parsed.error;
  try {
    const site = await retry(() => updateMeasureSite(id, parsed.data));
    if (!site) return badRequest("Punto no encontrado.");
    return Response.json({ site });
  } catch (err) {
    return serverError(err);
  }
}
