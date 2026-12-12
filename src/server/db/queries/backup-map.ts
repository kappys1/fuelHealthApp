import type { PlanVariant } from "@/lib/macros";
import type { SessionFranja } from "@/lib/training-slot";
import * as schema from "../schema";

/*
  Mapeos puros del restore (sin dependencia del cliente de BD) → testeables sin
  conexión. Hoy: la fila de meal_entries, que conserva la base inmutable + cantidad
  (F06) en el round-trip export → restore (AC6).
*/

const n = (v: unknown): number | null =>
  v == null || v === "" ? null : Number(v);
const s = (v: unknown): string | null => (v == null ? null : String(v));
const dt = (v: unknown): Date =>
  v instanceof Date ? new Date(v.getTime()) : v ? new Date(String(v)) : new Date();
/** Como `dt` pero conserva el null (un día puede no tener sesión adaptada). */
const dtOrNull = (v: unknown): Date | null => (v == null ? null : dt(v));

/**
 * Mapea una fila de meal_entries del archivo de export a la fila de inserción,
 * conservando la base inmutable + cantidad (F06). Los campos de base son nullable
 * (aditivos): un export previo a F06 no los trae → quedan null (entrada fija).
 */
/**
 * Normaliza el jsonb `variants` de una fila de plan_options del export (F08). Un
 * export previo a F08 no lo trae → []; nunca inventa. Coerciona macros por si el
 * archivo las trae como string. Cada variante lleva sus macros a los gramos
 * pautados de la opción (base_g).
 */
export function variantsFromRow(v: unknown): PlanVariant[] {
  if (!Array.isArray(v)) return [];
  return v.map((raw) => {
    const o = (raw ?? {}) as Record<string, unknown>;
    return {
      nombre: String(o.nombre ?? ""),
      kcal: Number(o.kcal ?? 0),
      prot: Number(o.prot ?? 0),
      carb: Number(o.carb ?? 0),
      fat: Number(o.fat ?? 0),
    };
  });
}

/**
 * Mapea una fila de plan_options del archivo de export a la fila de inserción,
 * conservando las variantes (F08) en el round-trip. `dietVersionId` ya viene
 * remapeado por el llamador (el restore reasigna ids de diet_versions).
 */
export function planOptionImportRow(
  r: Record<string, unknown>,
  dietVersionId: number,
) {
  return {
    dietVersionId,
    meal: r.meal as (typeof schema.mealEnum.enumValues)[number],
    grp: r.grp as (typeof schema.grpEnum.enumValues)[number],
    name: String(r.name ?? ""),
    baseG: n(r.baseG),
    // Export anterior a F19: la columna no existía y rotulaba implícitamente g.
    unit: (r.unit ?? "g") as (typeof schema.productUnitEnum.enumValues)[number],
    kcal: Number(r.kcal ?? 0),
    prot: Number(r.prot ?? 0),
    carb: Number(r.carb ?? 0),
    fat: Number(r.fat ?? 0),
    variants: variantsFromRow(r.variants),
    sort: Number(r.sort ?? 0),
  };
}

export function mealEntryImportRow(r: Record<string, unknown>) {
  return {
    date: String(r.date),
    meal: r.meal as (typeof schema.mealEnum.enumValues)[number],
    name: String(r.name ?? ""),
    kcal: Number(r.kcal ?? 0),
    prot: Number(r.prot ?? 0),
    carb: Number(r.carb ?? 0),
    fat: Number(r.fat ?? 0),
    source: r.source as (typeof schema.mealSourceEnum.enumValues)[number],
    photoUrl: s(r.photoUrl),
    grams: n(r.grams),
    unit: (r.unit ?? "g") as (typeof schema.productUnitEnum.enumValues)[number],
    baseG: n(r.baseG),
    baseKcal: n(r.baseKcal),
    baseProt: n(r.baseProt),
    baseCarb: n(r.baseCarb),
    baseFat: n(r.baseFat),
    clientMutationId: s(r.clientMutationId),
    clientMutationIndex: n(r.clientMutationIndex),
    createdAt: dt(r.createdAt),
  };
}

/** Mapea el marcador temporal sin inventar hora para exports antiguos. */
export function bloatEventImportRow(r: Record<string, unknown>) {
  return {
    date: String(r.date),
    severity: r.severity as (typeof schema.bloatEnum.enumValues)[number],
    occurredAt: String(r.occurredAt),
    createdAt: dt(r.createdAt),
  };
}

/** Mapea un marcador flexible; el estado prevista/real se deriva tras restaurar. */
export function flexibleMealImportRow(r: Record<string, unknown>) {
  return {
    date: String(r.date),
    meal: r.meal as (typeof schema.mealEnum.enumValues)[number],
    createdAt: dt(r.createdAt),
  };
}

/**
 * Fila de `days` del export a fila de inserción. Los tres campos de la **sesión
 * adaptada** (F26 Fase 2) son aditivos: un backup anterior no los trae y quedan
 * null — el día se restaura igual que siempre, sin adaptada (AC11).
 */
export function dayImportRow(r: Record<string, unknown>) {
  return {
    date: String(r.date),
    weight: n(r.weight),
    waterL: n(r.waterL),
    bodyFatPct: n(r.bodyFatPct),
    sessionLabel: s(r.sessionLabel),
    sessionKcal: n(r.sessionKcal),
    sessionRef: n(r.sessionRef),
    phase: (r.phase ?? null) as (typeof schema.phaseEnum.enumValues)[number] | null,
    bloat: (r.bloat ?? null) as (typeof schema.bloatEnum.enumValues)[number] | null,
    notes: s(r.notes),
    adaptedSession: s(r.adaptedSession),
    adaptedReason: s(r.adaptedReason),
    adaptedAt: dtOrNull(r.adaptedAt),
  };
}

/** Sesión de un backup F20; los exports anteriores restauran franja desconocida. */
export function trainingSessionImportRow(r: Record<string, unknown>) {
  return {
    planId: Number(r.planId),
    key: String(r.key),
    nombre: String(r.nombre),
    tipo: r.tipo as (typeof schema.trainingTipoEnum.enumValues)[number],
    contenido: String(r.contenido),
    kcalMin: n(r.kcalMin),
    kcalMax: n(r.kcalMax),
    duracionMin: n(r.duracionMin),
    franja: (r.franja ?? null) as SessionFranja | null,
    sort: Number(r.sort),
  };
}

/*
  F30 · perímetros. Puntos por defecto = semilla de la migración 0022 (mismos
  nombres y orden). Un backup anterior a F30 (v1–v3) no trae puntos: el restore los
  repone para que el formulario no quede vacío.
*/
export const DEFAULT_MEASURE_SITES = [
  { id: 1, name: "Cintura (ombligo)", sort: 0, active: true },
  { id: 2, name: "Brazo (relajado, punto medio)", sort: 1, active: true },
  { id: 3, name: "Muslo (punto medio)", sort: 2, active: true },
] as const;

/** Fila de body_measure_sites del export → inserción (conserva el id). */
export function bodyMeasureSiteImportRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    name: String(r.name),
    sort: Number(r.sort),
    active: r.active !== false,
    createdAt: dt(r.createdAt),
  };
}

/** Fila de body_measurements del export → inserción (conserva id y FK). */
export function bodyMeasurementImportRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    date: String(r.date),
    source: String(r.source),
    siteId: Number(r.siteId),
    valueCm: Number(r.valueCm),
    note: s(r.note),
    createdAt: dt(r.createdAt),
  };
}
