import { and, asc, eq, inArray, max } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type {
  BodyMeasureSite,
  BodyMeasurement,
  MeasureSource,
} from "@/server/analytics/perimeters";
import { db, schema } from "@/server/db";

/*
  Perímetros (F30). Lectura cruda (puntos + medidas); las diferencias por punto y
  fuente las calcula analytics/perimeters (puro), en cliente y servidor.
  Nunca se borra un punto: se desactiva y su historial se queda.
*/

export interface PerimetersData {
  sites: BodyMeasureSite[];
  measurements: BodyMeasurement[];
}

export async function listPerimeters(): Promise<PerimetersData> {
  const [sites, rows] = await Promise.all([
    db
      .select()
      .from(schema.bodyMeasureSites)
      .orderBy(asc(schema.bodyMeasureSites.sort), asc(schema.bodyMeasureSites.id)),
    db
      .select()
      .from(schema.bodyMeasurements)
      .orderBy(asc(schema.bodyMeasurements.date), asc(schema.bodyMeasurements.id)),
  ]);
  return {
    sites: sites.map((s) => ({ id: s.id, name: s.name, sort: s.sort, active: s.active })),
    measurements: rows.map((r) => ({
      id: r.id,
      date: r.date,
      source: r.source as MeasureSource,
      siteId: r.siteId,
      valueCm: r.valueCm,
    })),
  };
}

interface SessionKey {
  date: string;
  source: MeasureSource;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Guarda una sesión (alta o edición) en una única transacción (`db.batch`): borra
 * los puntos enviados en la clave destino (y en la original si cambió) y reinserta
 * los que traen valor. Los puntos NO enviados (p. ej. desactivados) no se tocan.
 */
export async function savePerimeterSession(input: {
  date: string;
  source: MeasureSource;
  values: { siteId: number; valueCm: number | null }[];
  original?: SessionKey;
}): Promise<void> {
  const siteIds = input.values.map((v) => v.siteId);
  if (siteIds.length === 0) return;
  const keys: SessionKey[] = [{ date: input.date, source: input.source }];
  if (
    input.original &&
    (input.original.date !== input.date || input.original.source !== input.source)
  ) {
    keys.push(input.original);
  }
  const t = schema.bodyMeasurements;
  const queries: BatchItem<"pg">[] = keys.map((k) =>
    db
      .delete(t)
      .where(and(eq(t.date, k.date), eq(t.source, k.source), inArray(t.siteId, siteIds))),
  );
  const rows = input.values.flatMap((v) =>
    v.valueCm == null
      ? []
      : [{ date: input.date, source: input.source, siteId: v.siteId, valueCm: round1(v.valueCm) }],
  );
  if (rows.length) queries.push(db.insert(t).values(rows));
  await db.batch(queries as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
}

export async function deletePerimeterSession(key: SessionKey): Promise<void> {
  const t = schema.bodyMeasurements;
  await db.delete(t).where(and(eq(t.date, key.date), eq(t.source, key.source)));
}

export async function createMeasureSite(name: string) {
  const [agg] = await db
    .select({ top: max(schema.bodyMeasureSites.sort) })
    .from(schema.bodyMeasureSites);
  const top = agg?.top ?? null;
  const [row] = await db
    .insert(schema.bodyMeasureSites)
    .values({ name, sort: (top ?? -1) + 1 })
    .returning();
  return row!;
}

export async function updateMeasureSite(
  id: number,
  patch: { name?: string; active?: boolean },
) {
  const [row] = await db
    .update(schema.bodyMeasureSites)
    .set(patch)
    .where(eq(schema.bodyMeasureSites.id, id))
    .returning();
  return row ?? null;
}

/** Reordena: `ids` en el orden deseado → sort = índice. */
export async function reorderMeasureSites(ids: number[]): Promise<void> {
  const queries: BatchItem<"pg">[] = ids.map((id, sort) =>
    db
      .update(schema.bodyMeasureSites)
      .set({ sort })
      .where(eq(schema.bodyMeasureSites.id, id)),
  );
  await db.batch(queries as [BatchItem<"pg">, ...BatchItem<"pg">[]]);
}
