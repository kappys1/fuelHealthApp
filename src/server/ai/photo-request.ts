import { z } from "zod";
import { dateZ, mealZ } from "@/lib/schemas";
import { CHAT_IMAGES_MAX_TOTAL_CHARS, chatImageSchema } from "./chat-turn";

/*
  Cuerpo de /api/ai/photo (F-IA-1). F29 (DECISIONS #109): `menu` opcional, la foto
  del menú del comedor. Se valida como las fotos del Chat (MIME + base64 canónico)
  y, con menú, plato + menú no pueden pasar del tope total (bajo los 4,5 MB de
  Vercel). Sin menú, el contrato es el de siempre.
*/
export const photoRequestSchema = z
  .object({
    imageBase64: z.string().min(1),
    mediaType: z.string().min(1).max(80),
    meal: mealZ,
    note: z.string().max(600).nullable().optional(),
    date: dateZ,
    menu: chatImageSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.menu) return;
    const total = value.imageBase64.length + value.menu.base64.length;
    if (total > CHAT_IMAGES_MAX_TOTAL_CHARS) {
      ctx.addIssue({
        code: "custom",
        path: ["menu"],
        message:
          "La foto del plato y la del menú superan el tamaño total permitido (4 MB).",
      });
    }
  });

export type PhotoRequest = z.infer<typeof photoRequestSchema>;

/** Mensaje visible del primer problema de validación (nunca «Datos inválidos» mudo). */
export function photoRequestErrorMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Datos inválidos.";
}
