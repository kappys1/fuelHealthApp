import { and, asc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  DEFAULT_PACE_UNIT,
  type MeasureType,
  numbersToPaceSeconds,
  paceDistance,
} from "@/lib/marks";
import { db, schema } from "@/server/db";

/*
  Queries de marcas / registros de rendimiento (F03). Molde: med.ts (CRUD retroactivo
  con fecha libre) + training.ts (padre + hijos). "Última"/"mejor"/"¿mejora?" NO se
  calculan aquí: se derivan en lectura con lib/marks.ts (client-safe) → sin
  desincronización. Estas queries solo leen/escriben filas.
*/

export interface MarkEntryDTO {
  id: number;
  markId: number;
  value: number;
  recordedOn: string;
  note: string | null;
}

export interface MarkDTO {
  id: number;
  name: string;
  measureType: MeasureType;
  unit: string;
  family: string | null;
  entries: MarkEntryDTO[];
}

/**
 * Todas las marcas con sus entradas (ascendente por fecha). Datos pequeños para un
 * usuario único → sin lazy-load. Lo consumen el bloque de Plan·Entrenos, el sheet
 * de detalle, el carril del Historial y el contexto de IA (Chat/Visita).
 */
export async function listMarksWithEntries(): Promise<MarkDTO[]> {
  const [marks, entries] = await Promise.all([
    db
      .select()
      .from(schema.performanceMarks)
      .orderBy(
        asc(schema.performanceMarks.name),
        asc(schema.performanceMarks.id),
      ),
    db
      .select()
      .from(schema.markEntries)
      .orderBy(
        asc(schema.markEntries.recordedOn),
        asc(schema.markEntries.id),
      ),
  ]);

  const byMark = new Map<number, MarkEntryDTO[]>();
  for (const e of entries) {
    const list = byMark.get(e.markId) ?? [];
    list.push({
      id: e.id,
      markId: e.markId,
      value: e.value,
      recordedOn: e.recordedOn,
      note: e.note,
    });
    byMark.set(e.markId, list);
  }

  return marks.map((m) => ({
    id: m.id,
    name: m.name,
    measureType: m.measureType as MeasureType,
    unit: m.unit,
    family: m.family,
    entries: byMark.get(m.id) ?? [],
  }));
}

export async function createMark(input: {
  name: string;
  measureType: MeasureType;
  unit: string;
  family?: string | null;
}): Promise<{ id: number }> {
  const [row] = await db
    .insert(schema.performanceMarks)
    .values({
      name: input.name,
      measureType: input.measureType,
      unit: input.unit,
      family: input.family ?? null,
    })
    .returning({ id: schema.performanceMarks.id });
  if (!row) throw new Error("No se pudo crear la marca.");
  return row;
}

export async function addMarkEntry(input: {
  markId: number;
  value: number;
  recordedOn: string;
  note: string | null;
}): Promise<MarkEntryDTO> {
  const [row] = await db
    .insert(schema.markEntries)
    .values({
      markId: input.markId,
      value: input.value,
      recordedOn: input.recordedOn,
      note: input.note,
    })
    .returning();
  if (!row) throw new Error("No se pudo añadir la entrada.");
  return {
    id: row.id,
    markId: row.markId,
    value: row.value,
    recordedOn: row.recordedOn,
    note: row.note,
  };
}

export async function updateMarkEntry(
  id: number,
  patch: { value?: number; recordedOn?: string; note?: string | null },
): Promise<void> {
  await db.update(schema.markEntries).set(patch).where(eq(schema.markEntries.id, id));
}

/**
 * Edita la marca en sí (F11): nombre, familia y/o unidad (#117). NO toca measureType
 * (cambiar el tipo invalidaría las entradas — decisión firme de la spec). `family: null`
 * la vacía. Molde de updateMarkEntry.
 */
export async function updateMark(
  id: number,
  patch: { name?: string; family?: string | null; unit?: string },
): Promise<void> {
  await db.update(schema.performanceMarks).set(patch).where(eq(schema.performanceMarks.id, id));
}

/**
 * Convierte en Ritmo una marca creada con otro tipo (#118): valores a segundos + tipo
 * `time` en una única transacción (`db.batch`), para no dejar nunca la serie a medias.
 * No-op si ya es de tiempo → un reintento no reconvierte.
 */
export async function convertMarkToPace(id: number): Promise<void> {
  const [mark] = await db
    .select()
    .from(schema.performanceMarks)
    .where(eq(schema.performanceMarks.id, id));
  if (!mark) throw new Error("La marca no existe.");
  if (mark.measureType === "time") return;

  const entries = await db
    .select()
    .from(schema.markEntries)
    .where(eq(schema.markEntries.markId, id));
  const seconds = numbersToPaceSeconds(entries.map((e) => e.value));
  const queries: BatchItem<"pg">[] = [
    db
      .update(schema.performanceMarks)
      .set({
        measureType: "time",
        unit: paceDistance(mark.unit) ? mark.unit : DEFAULT_PACE_UNIT,
      })
      .where(eq(schema.performanceMarks.id, id)),
    ...entries.map((e, i) =>
      db
        .update(schema.markEntries)
        .set({ value: seconds[i] ?? e.value })
        .where(and(eq(schema.markEntries.id, e.id), eq(schema.markEntries.markId, id))),
    ),
  ];
  await db.batch(queries as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
}

export async function deleteMarkEntry(id: number): Promise<void> {
  await db.delete(schema.markEntries).where(eq(schema.markEntries.id, id));
}

/** Borra una marca entera (cascade a sus entradas). Requiere confirmación en UI (07). */
export async function deleteMark(id: number): Promise<void> {
  await db.delete(schema.performanceMarks).where(eq(schema.performanceMarks.id, id));
}
