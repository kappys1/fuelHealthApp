import { z } from "zod";
import { TRAINING_SLOTS } from "@/lib/training-slot";
import { isDayKey } from "@/lib/dates";
import { MEASURE_TYPES } from "@/lib/marks";
import { TRAINING_TIPOS } from "@/lib/training";

// Zod compartido de los boundaries (API routes). Coincide con los enums del schema.
export const mealZ = z.enum(["almuerzo", "comida", "merienda", "cena", "extra"]);
export const flexibleMealZ = z.enum(["almuerzo", "comida", "merienda", "cena"]);
export const grpZ = z.enum([
  "Verdura",
  "Hidratos",
  "Proteína",
  "Grasa",
  "Otros",
  "Opción única",
]);
export const phaseZ = z.enum(["carga", "competicion", "recuperacion"]);
export const bloatZ = z.enum(["ninguna", "leve", "moderada", "alta"]);
export const dateZ = z.string().refine(isDayKey, "Fecha inválida.");
export const localTimeZ = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/, "Hora inválida.")
  .transform((value) => (value.length === 5 ? `${value}:00` : value));
export const bloatEventCreateZ = z.object({
  date: dateZ,
  severity: bloatZ,
  occurredAt: localTimeZ,
});
export const bloatEventPatchZ = z
  .object({
    severity: bloatZ.optional(),
    occurredAt: localTimeZ.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "No hay cambios.");
export const sourceZ = z.enum(["plan", "foto", "manual", "ia", "fav", "plantilla"]);
export const productUnitZ = z.enum(["g", "ml", "ud"]);

// Tope del mensaje del chat: cabe un menú de comedor entero pegado. Compartido
// para que cliente (aviso en vivo) y servidor (validación) no se desincronicen.
export const CHAT_MAX_CHARS = 8000;

export const newEntryZ = z.object({
  meal: mealZ,
  name: z.string().min(1).max(600),
  kcal: z.number().int().min(0).max(20000),
  prot: z.number().min(0).max(2000),
  carb: z.number().min(0).max(2000),
  fat: z.number().min(0).max(2000),
  source: sourceZ,
  // Ruta autenticada propia (/api/photos/view?p=…), no una URL absoluta pública:
  // la store de fotos es privada y se sirve con sesión (02 §3.2).
  photoUrl: z.string().min(1).max(600).nullable().optional(),
  // Gramos como dato de primera clase (F06): base inmutable + cantidad al crear.
  grams: z.number().int().min(0).max(20000).nullable().optional(),
  // Compatibilidad: entradas de foto/manual/clientes anteriores siguen siendo g.
  unit: productUnitZ.default("g"),
  baseG: z.number().int().min(0).max(20000).nullable().optional(),
  baseKcal: z.number().int().min(0).max(20000).nullable().optional(),
  baseProt: z.number().min(0).max(2000).nullable().optional(),
  baseCarb: z.number().min(0).max(2000).nullable().optional(),
  baseFat: z.number().min(0).max(2000).nullable().optional(),
});

// Productos (F07 · catálogo). grupo nullable (la etiqueta puede no clasificar);
// baseG null = producto fijo (por unidad, sin escalado).
export const productSourceZ = z.enum(["etiqueta", "manual", "estimado", "legacy"]);
// Unidad de visualización (F10). Default 'g' → un cliente/import previo sin `unit`
// no rompe (restore de export antiguo).
export const productCreateZ = z.object({
  name: z.string().min(1).max(200),
  baseG: z.number().int().min(0).max(5000).nullable(),
  baseKcal: z.number().int().min(0).max(20000),
  baseProt: z.number().min(0).max(2000),
  baseCarb: z.number().min(0).max(2000),
  baseFat: z.number().min(0).max(2000),
  grupo: grpZ.nullable(),
  source: productSourceZ,
  unit: productUnitZ.default("g"),
  pinned: z.boolean(),
});
export const productPatchZ = productCreateZ.partial();

// MED (F5.1): fecha + grasa/músculo/peso en kg. Cada campo opcional (una MED
// puede no traer todos los valores); la fecha es libre (entrada retroactiva).
const medKgZ = z.number().min(0).max(500).nullable();
export const medInputZ = z.object({
  date: dateZ,
  fatKg: medKgZ,
  muscleKg: medKgZ,
  weightKg: medKgZ,
});
export const medPatchZ = medInputZ.partial();

// Variante intercambiable de una opción (F08). Macros a los gramos pautados de la
// opción (base_g). El importador la rellena; la edición manual del plan no la manda
// (Fase 2, aplazable) → default []. `nombre` corto (p. ej. "Ternera").
export const planVariantZ = z.object({
  nombre: z.string().min(1).max(80),
  kcal: z.number().int().min(0).max(20000),
  prot: z.number().min(0).max(2000),
  carb: z.number().min(0).max(2000),
  fat: z.number().min(0).max(2000),
});

export const optionZ = z.object({
  meal: mealZ,
  grp: grpZ,
  name: z.string().min(1).max(200),
  baseG: z.number().int().min(0).max(5000).nullable(),
  // Default compatible con importaciones/clientes anteriores a F19.
  unit: productUnitZ.default("g"),
  kcal: z.number().int().min(0).max(20000),
  prot: z.number().min(0).max(2000),
  carb: z.number().min(0).max(2000),
  fat: z.number().min(0).max(2000),
  variants: z.array(planVariantZ).max(12).default([]),
});

// PATCH no debe materializar defaults: omitir `unit`/`variants` significa conservar
// el valor persistido, no resetearlo a g/[].
export const optionPatchZ = optionZ
  .extend({
    unit: productUnitZ,
    variants: z.array(planVariantZ).max(12),
  })
  .partial();

// Crear una versión de dieta COMPLETA desde importación (F-IA-9).
export const dietVersionCreateZ = z.object({
  effectiveFrom: dateZ,
  kcal: z.number().int().min(0).max(20000),
  prot: z.number().min(0).max(2000),
  carb: z.number().min(0).max(2000).nullable(),
  fat: z.number().min(0).max(2000).nullable(),
  options: z.array(optionZ).max(200),
});

// Crear un plan de entrenamiento COMPLETO desde importación (F-IA-10).
export const trainingSourceZ = z.enum(["pdf", "foto", "texto"]);
export const trainingTipoZ = z.enum(TRAINING_TIPOS);
export const trainingSlotZ = z.enum(TRAINING_SLOTS);
export const sessionFranjaRequiredZ = z.enum(["mañana", "tarde"]);
export const sessionFranjaZ = sessionFranjaRequiredZ.nullable();
export const trainingSessionCreateZ = z.object({
  key: z.string().max(40),
  nombre: z.string().min(1).max(200),
  tipo: trainingTipoZ,
  contenido: z.string().max(20000),
  kcalMin: z.number().int().min(0).max(20000).nullable(),
  kcalMax: z.number().int().min(0).max(20000).nullable(),
  duracionMin: z.number().int().min(0).max(1000).nullable(),
});
export const trainingPlanCreateZ = z.object({
  requestId: z.uuid(),
  programa: z.string().min(1).max(120),
  etiqueta: z.string().min(1).max(120),
  source: trainingSourceZ,
  // Clientes V2 persisten el rango lunes-domingo aunque haya días sin asignar.
  weekStart: dateZ.optional(),
  sessions: z.array(trainingSessionCreateZ).min(1).max(20),
  // sessionIndex apunta al índice de `sessions` (orden de la vista previa).
  assignments: z
    .array(
      z.object({
        sessionIndex: z.number().int().min(0),
        date: dateZ,
        franja: sessionFranjaRequiredZ,
      }),
    )
    .max(31),
});

// F17 · Una sesión canónica por fecha (Plan↔Hoy) + snapshot reversible.
export const canonicalTrainingSessionZ = z.object({
  date: dateZ,
  session: trainingSessionCreateZ.omit({ key: true }).extend({
    key: z.string().max(40).optional(),
    franja: sessionFranjaRequiredZ,
  }),
});
const canonicalDaySnapshotZ = z.object({
  exists: z.boolean(),
  sessionRef: z.number().int().positive().nullable(),
  sessionLabel: z.string().max(200).nullable(),
  sessionKcal: z.number().int().min(0).max(20000).nullable(),
});
const canonicalSessionSnapshotZ = trainingSessionCreateZ.extend({
  id: z.number().int().positive(),
  planId: z.number().int().positive(),
  franja: sessionFranjaZ,
  sort: z.number().int().min(0),
});
export const canonicalTrainingUndoZ = z.object({
  date: dateZ,
  writtenSessionId: z.number().int().positive(),
  createdSession: z.boolean(),
  createdPlanId: z.number().int().positive().nullable(),
  previousDay: canonicalDaySnapshotZ,
  previousSession: canonicalSessionSnapshotZ.nullable(),
});

/*
  Sesión adaptada del día (F26 Fase 2). `session` admite cadena vacía a
  propósito: guardar vacío = quitar la adaptada (la única salida si se guarda
  una por error y el toast de deshacer ya se fue).
*/
export const adaptedSessionSaveZ = z.object({
  date: dateZ,
  session: z.string().max(20000),
  reason: z.string().max(300),
});
export const adaptedSessionUndoZ = z.object({
  date: dateZ,
  session: z.string().max(20000).nullable(),
  reason: z.string().max(300).nullable(),
  at: z.string().nullable(),
  writtenAt: z.string(),
});

// Marcas / registros de rendimiento (F03). `value` en unidades guardadas (segundos
// si el tipo es tiempo). measureType fija la dirección de "mejor" y la unidad.
export const measureTypeZ = z.enum(MEASURE_TYPES);
const markValueZ = z.number().min(0).max(1_000_000);
export const markCreateZ = z.object({
  name: z.string().min(1).max(120),
  measureType: measureTypeZ,
  unit: z.string().min(1).max(20),
  // Familia opcional (F04): etiqueta libre para agrupar; se captura ahora.
  family: z.string().max(60).nullable().optional(),
});
export const markEntryCreateZ = z.object({
  value: markValueZ,
  recordedOn: dateZ,
  note: z.string().max(600).nullable().optional(),
});
export const markEntryPatchZ = z.object({
  value: markValueZ.optional(),
  recordedOn: dateZ.optional(),
  note: z.string().max(600).nullable().optional(),
});
// Editar la marca (F11): nombre, familia y/o unidad (#117). No toca measureType
// (cambiar el tipo invalidaría las entradas). `family: null` la vacía.
export const markPatchZ = z.object({
  name: z.string().min(1).max(120).optional(),
  family: z.string().max(60).nullable().optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  // Convierte la marca en Ritmo y sus valores a segundos (#118).
  toPace: z.literal(true).optional(),
});

// F30 · Perímetros. Una sesión = (fecha, fuente) + un valor en cm por punto; null =
// ese punto no se midió (o se borra al editar). `original` = clave previa al editar.
export const measureSourceZ = z.enum(["propia", "nutricionista"]);
const perimeterKeyZ = z.object({ date: dateZ, source: measureSourceZ });
export const perimeterSessionZ = perimeterKeyZ.extend({
  values: z
    .array(
      z.object({
        siteId: z.number().int().positive(),
        valueCm: z.number().min(1).max(300).nullable(),
      }),
    )
    .max(50),
  original: perimeterKeyZ.optional(),
});
export const perimeterSessionKeyZ = perimeterKeyZ;
export const measureSiteCreateZ = z.object({ name: z.string().trim().min(1).max(60) });
export const measureSitePatchZ = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  active: z.boolean().optional(),
});
export const measureSiteOrderZ = z.object({
  ids: z.array(z.number().int().positive()).min(1).max(50),
});
