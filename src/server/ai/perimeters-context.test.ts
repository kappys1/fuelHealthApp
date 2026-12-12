import { describe, expect, it } from "vitest";
import type { BodyMeasureSite, BodyMeasurement } from "@/server/analytics/perimeters";
import { appendContextLine, chatPerimeterLine, visitPerimeterLine } from "./context";

/*
  F30 Fase 2 · líneas de contexto de perímetros (dato precalculado, sin cambio de
  prompt). AC 8: sin medidas en los últimos 60 días, el contexto del Chat queda
  byte-idéntico al de antes de F30.
*/
const sites: BodyMeasureSite[] = [
  { id: 1, name: "Cintura (ombligo)", sort: 0, active: true },
  { id: 2, name: "Brazo (relajado, punto medio)", sort: 1, active: true },
];
const rows: BodyMeasurement[] = [
  { id: 1, date: "2026-11-01", source: "propia", siteId: 1, valueCm: 82 },
  { id: 2, date: "2026-11-01", source: "nutricionista", siteId: 1, valueCm: 85 },
  { id: 3, date: "2026-12-05", source: "propia", siteId: 1, valueCm: 80.9 },
  { id: 4, date: "2026-12-05", source: "propia", siteId: 2, valueCm: 35 },
];

describe("chatPerimeterLine — gate de 60 días (AC 8)", () => {
  it("sin medidas en los últimos 60 días devuelve vacío y el bloque no cambia", () => {
    const base = "Déficit real (báscula, 30 d) — ESTE es el juez…\nAdherencia 14 d: 90 %.";
    const stale = chatPerimeterLine({ sites, measurements: rows }, "2027-03-01");
    expect(stale).toBe("");
    expect(appendContextLine(base, stale)).toBe(base);
    expect(appendContextLine(base, chatPerimeterLine({ sites, measurements: [] }, "2026-12-12"))).toBe(base);
  });

  it("con medidas recientes da último valor y diferencia de la misma fuente", () => {
    expect(chatPerimeterLine({ sites, measurements: rows }, "2026-12-12")).toBe(
      [
        "Perímetros (cm; cada fuente comparada solo consigo misma), últimos 60 días:",
        "- Cintura (ombligo) · propia: 80,9 (2026-12-05), -1,1 vs 82 (2026-11-01)",
        "- Cintura (ombligo) · nutricionista: 85 (2026-11-01), sin medida anterior de esta fuente",
        "- Brazo (relajado, punto medio) · propia: 35 (2026-12-05), sin medida anterior de esta fuente",
      ].join("\n"),
    );
  });
});

describe("visitPerimeterLine — desde la visita anterior", () => {
  it("compara contra el valor de la misma fuente en o antes de la visita", () => {
    expect(visitPerimeterLine({ sites, measurements: rows }, "2026-11-01")).toBe(
      [
        "Perímetros (cm; cada fuente comparada solo consigo misma) desde la visita anterior (2026-11-01):",
        "- Cintura (ombligo) · propia: 80,9 (2026-12-05), -1,1 vs 82 (2026-11-01)",
        "- Brazo (relajado, punto medio) · propia: 35 (2026-12-05), sin medida anterior de esta fuente",
      ].join("\n"),
    );
  });

  it("sin nada medido después de la visita no añade nada", () => {
    expect(visitPerimeterLine({ sites, measurements: rows }, "2026-12-05")).toBe("");
  });
});
