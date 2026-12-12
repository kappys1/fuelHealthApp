import { ensureAuth, parseBody, serverError } from "@/lib/api";
import { retry } from "@/lib/retry";
import { measureSiteOrderZ } from "@/lib/schemas";
import { reorderMeasureSites } from "@/server/db/queries/perimeters";

// F30 · reordenar los puntos (ids en el orden deseado).
export async function PUT(request: Request) {
  const unauth = await ensureAuth();
  if (unauth) return unauth;
  const parsed = await parseBody(request, measureSiteOrderZ);
  if ("error" in parsed) return parsed.error;
  try {
    await retry(() => reorderMeasureSites(parsed.data.ids));
    return Response.json({ ok: true });
  } catch (err) {
    return serverError(err);
  }
}
