/*
  Perímetros corporales (F30) — PURO.

  Principio 5 (no negociable): cada fuente se compara SOLO consigo misma. La
  diferencia de una medida es `actual − anterior` del MISMO punto y la MISMA fuente
  (patrón de analytics/medDeltas). Nunca hay un «propia vs nutricionista».

  Sin juicio del signo: que la cintura suba es mala señal en un déficit y esperable
  en un volumen. Aquí solo hay aritmética; la UI pinta las diferencias en neutro.
*/

export type MeasureSource = "propia" | "nutricionista";
export const MEASURE_SOURCES: readonly MeasureSource[] = ["propia", "nutricionista"];

export interface BodyMeasureSite {
  id: number;
  name: string;
  sort: number;
  active: boolean;
}

export interface BodyMeasurement {
  id: number;
  date: string; // 'YYYY-MM-DD' (Europe/Madrid)
  source: MeasureSource;
  siteId: number;
  valueCm: number;
}

export interface MeasurementWithDelta extends BodyMeasurement {
  /** actual − anterior del mismo punto y fuente; null si no hay anterior. */
  deltaCm: number | null;
  prevDate: string | null;
}

export interface SiteSeriesPoint {
  date: string;
  propia: number | null;
  nutricionista: number | null;
}

export interface SiteSummary {
  siteId: number;
  name: string;
  active: boolean;
  latest: Record<MeasureSource, MeasurementWithDelta | null>;
  series: SiteSeriesPoint[];
}

export interface MeasureSession {
  date: string;
  source: MeasureSource;
  /** valor en cm por siteId */
  values: Record<number, number>;
}

const byDate = (a: BodyMeasurement, b: BodyMeasurement) =>
  a.date.localeCompare(b.date) || a.id - b.id;

const sortSites = (sites: readonly BodyMeasureSite[]) =>
  [...sites].sort((a, b) => a.sort - b.sort || a.id - b.id);

function diff(cur: number, prev: number): number {
  return Math.round((cur - prev) * 10) / 10;
}

/** Ascendente por fecha, con la diferencia vs la anterior del mismo punto y fuente. */
export function measurementDeltas(
  rows: readonly BodyMeasurement[],
): MeasurementWithDelta[] {
  const last = new Map<string, BodyMeasurement>();
  return [...rows].sort(byDate).map((r) => {
    const key = `${r.siteId}\u0000${r.source}`;
    const prev = last.get(key) ?? null;
    last.set(key, r);
    return {
      ...r,
      deltaCm: prev ? diff(r.valueCm, prev.valueCm) : null,
      prevDate: prev?.date ?? null,
    };
  });
}

/**
 * Lectura por punto: activos (aunque estén vacíos) + desactivados que tienen
 * historial (nunca se pierde lo medido). Orden por `sort`.
 */
export function siteSummaries(
  sites: readonly BodyMeasureSite[],
  rows: readonly BodyMeasurement[],
): SiteSummary[] {
  const withDelta = measurementDeltas(rows);
  return sortSites(sites).flatMap((site) => {
    const own = withDelta.filter((r) => r.siteId === site.id);
    if (!site.active && own.length === 0) return [];
    const latest: SiteSummary["latest"] = { propia: null, nutricionista: null };
    const series = new Map<string, SiteSeriesPoint>();
    for (const r of own) {
      latest[r.source] = r;
      const point = series.get(r.date) ?? { date: r.date, propia: null, nutricionista: null };
      point[r.source] = r.valueCm;
      series.set(r.date, point);
    }
    return [
      {
        siteId: site.id,
        name: site.name,
        active: site.active,
        latest,
        series: [...series.values()],
      },
    ];
  });
}

/** Puntos que aparecen en el formulario: solo activos, por orden. */
export function formSites(sites: readonly BodyMeasureSite[]): BodyMeasureSite[] {
  return sortSites(sites).filter((s) => s.active);
}

/** Sesiones (fecha, fuente) descendentes, con el valor de cada punto. */
export function groupSessions(rows: readonly BodyMeasurement[]): MeasureSession[] {
  const sessions = new Map<string, MeasureSession>();
  for (const r of [...rows].sort(byDate)) {
    const key = `${r.date}\u0000${r.source}`;
    const s = sessions.get(key) ?? { date: r.date, source: r.source, values: {} };
    s.values[r.siteId] = r.valueCm;
    sessions.set(key, s);
  }
  return [...sessions.values()].sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      MEASURE_SOURCES.indexOf(a.source) - MEASURE_SOURCES.indexOf(b.source),
  );
}

/** Precarga del formulario: último valor de ESA fuente por punto activo (o null). */
export function prefillValues(
  sites: readonly BodyMeasureSite[],
  rows: readonly BodyMeasurement[],
  source: MeasureSource,
): Record<number, number | null> {
  const asc = [...rows].sort(byDate);
  const out: Record<number, number | null> = {};
  for (const site of formSites(sites)) {
    const own = asc.filter((r) => r.siteId === site.id && r.source === source);
    out[site.id] = own.at(-1)?.valueCm ?? null;
  }
  return out;
}

/** Fuente por defecto: la de la medición más reciente; sin datos, `propia`. */
export function lastSource(rows: readonly BodyMeasurement[]): MeasureSource {
  return [...rows].sort(byDate).at(-1)?.source ?? "propia";
}
