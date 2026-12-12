import { ensureAuth, parseBody, serverError } from "@/lib/api";
import { retry } from "@/lib/retry";
import { measureSiteCreateZ } from "@/lib/schemas";
import { createMeasureSite } from "@/server/db/queries/perimeters";

// F30 · añadir un punto de medida (p. ej. «Cadera»). Va al final del orden.
export async function POST(request: Request) {
  const unauth = await ensureAuth();
  if (unauth) return unauth;
  const parsed = await parseBody(request, measureSiteCreateZ);
  if ("error" in parsed) return parsed.error;
  try {
    const site = await retry(() => createMeasureSite(parsed.data.name));
    return Response.json({ site });
  } catch (err) {
    return serverError(err);
  }
}
