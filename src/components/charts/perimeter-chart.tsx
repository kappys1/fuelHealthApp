"use client";

import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { labelForKey } from "@/lib/dates";
import type { SiteSeriesPoint } from "@/server/analytics/perimeters";
import { ChartTooltip } from "./chart-tooltip";

/*
  Mini-serie de un punto de medida (F30): una línea por fuente, UN solo eje (sin
  doble eje). Las dos fuentes nunca se restan entre sí (principio 5): solo
  comparten lienzo. Colores de identidad de serie, no semánticos (no juzgan).
*/
export const SOURCE_COLOR = {
  propia: "var(--primary)",
  nutricionista: "var(--special)",
} as const;

export function PerimeterChart({ series }: { series: readonly SiteSeriesPoint[] }) {
  if (series.length < 2) return null;
  const values = series.flatMap((p) =>
    [p.propia, p.nutricionista].filter((v): v is number => v != null),
  );
  const lo = Math.floor(Math.min(...values) - 1);
  const hi = Math.ceil(Math.max(...values) + 1);
  const data = series.map((p) => ({
    ...p,
    label: labelForKey(p.date).replace(/^\S+\s/, ""),
  }));
  const has = (k: "propia" | "nutricionista") => series.some((p) => p[k] != null);

  return (
    <div className="h-24 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 6, right: 6, bottom: 0, left: -18 }}>
          <XAxis
            dataKey="label"
            tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--line)" }}
            minTickGap={24}
          />
          <YAxis
            domain={[lo, hi]}
            tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
            tickLine={false}
            axisLine={false}
            width={40}
            allowDecimals={false}
          />
          <Tooltip content={<ChartTooltip unit="cm" />} />
          {has("propia") ? (
            <Line
              type="monotone"
              dataKey="propia"
              name="Propia"
              stroke={SOURCE_COLOR.propia}
              strokeWidth={2}
              dot={{ r: 2.5, fill: SOURCE_COLOR.propia }}
              connectNulls
              isAnimationActive={false}
            />
          ) : null}
          {has("nutricionista") ? (
            <Line
              type="monotone"
              dataKey="nutricionista"
              name="Nutricionista"
              stroke={SOURCE_COLOR.nutricionista}
              strokeWidth={2}
              strokeDasharray="4 3"
              dot={{ r: 2.5, fill: SOURCE_COLOR.nutricionista }}
              connectNulls
              isAnimationActive={false}
            />
          ) : null}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
