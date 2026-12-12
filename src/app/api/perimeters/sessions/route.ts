import { ensureAuth, parseBody, serverError } from "@/lib/api";
import { retry } from "@/lib/retry";
import { perimeterSessionKeyZ, perimeterSessionZ } from "@/lib/schemas";
import {
  deletePerimeterSession,
  savePerimeterSession,
} from "@/server/db/queries/perimeters";

// F30 · guardar una sesión de medida (fecha + fuente; alta o edición).
export async function PUT(request: Request) {
  const unauth = await ensureAuth();
  if (unauth) return unauth;
  const parsed = await parseBody(request, perimeterSessionZ);
  if ("error" in parsed) return parsed.error;
  try {
    await retry(() => savePerimeterSession(parsed.data));
    return Response.json({ ok: true });
  } catch (err) {
    return serverError(err);
  }
}

// Borrar una sesión entera (el cliente pide confirmación antes).
export async function DELETE(request: Request) {
  const unauth = await ensureAuth();
  if (unauth) return unauth;
  const parsed = await parseBody(request, perimeterSessionKeyZ);
  if ("error" in parsed) return parsed.error;
  try {
    await retry(() => deletePerimeterSession(parsed.data));
    return Response.json({ ok: true });
  } catch (err) {
    return serverError(err);
  }
}
