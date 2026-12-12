import { ensureAuth, serverError } from "@/lib/api";
import { retry } from "@/lib/retry";
import { listPerimeters } from "@/server/db/queries/perimeters";

// F30 · Perímetros — puntos + medidas (refetch tras mutar).
export async function GET() {
  const unauth = await ensureAuth();
  if (unauth) return unauth;
  try {
    return Response.json(await retry(() => listPerimeters()));
  } catch (err) {
    return serverError(err);
  }
}
