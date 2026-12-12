import { describe, expect, it } from "vitest";
import {
  formSites,
  groupSessions,
  lastSource,
  measurementDeltas,
  perimeterChanges,
  prefillValues,
  siteSummaries,
  type BodyMeasureSite,
  type BodyMeasurement,
} from "./perimeters";

const sites: BodyMeasureSite[] = [
  { id: 2, name: "Brazo", sort: 1, active: true },
  { id: 1, name: "Cintura", sort: 0, active: true },
  { id: 3, name: "Muslo", sort: 2, active: false },
];

let nextId = 1;
const m = (
  date: string,
  source: BodyMeasurement["source"],
  siteId: number,
  valueCm: number,
): BodyMeasurement => ({ id: nextId++, date, source, siteId, valueCm });

describe("measurementDeltas — actual − anterior de la MISMA fuente (AC 5)", () => {
  it("nunca resta una medida del nutricionista a una propia", () => {
    const rows = [
      m("2026-11-01", "propia", 1, 82),
      m("2026-11-10", "nutricionista", 1, 84.5),
      m("2026-11-15", "propia", 1, 81.4),
    ];
    const out = measurementDeltas(rows);
    const nutri = out.find((r) => r.source === "nutricionista")!;
    const lastOwn = out.find((r) => r.date === "2026-11-15")!;
    // La primera del nutricionista no tiene anterior de SU fuente, aunque haya propias.
    expect(nutri.deltaCm).toBeNull();
    expect(nutri.prevDate).toBeNull();
    // La propia se compara con la propia anterior (82), no con la del nutricionista.
    expect(lastOwn.deltaCm).toBe(-0.6);
    expect(lastOwn.prevDate).toBe("2026-11-01");
  });

  it("separa por punto y ordena por fecha aunque lleguen desordenadas", () => {
    const rows = [
      m("2026-12-01", "propia", 2, 36),
      m("2026-11-01", "propia", 2, 35.2),
      m("2026-12-01", "propia", 1, 80),
    ];
    const out = measurementDeltas(rows);
    expect(out.map((r) => r.date)).toEqual(["2026-11-01", "2026-12-01", "2026-12-01"]);
    expect(out.find((r) => r.siteId === 2 && r.date === "2026-12-01")!.deltaCm).toBe(0.8);
    expect(out.find((r) => r.siteId === 1)!.deltaCm).toBeNull();
  });

  it("redondea a 1 decimal sin arrastre binario", () => {
    const out = measurementDeltas([
      m("2026-11-01", "propia", 1, 80.1),
      m("2026-11-15", "propia", 1, 80.3),
    ]);
    expect(out[1]!.deltaCm).toBe(0.2);
  });
});

describe("siteSummaries — último valor por punto y fuente", () => {
  it("da el último de cada fuente con su diferencia y la serie", () => {
    const rows = [
      m("2026-11-01", "propia", 1, 82),
      m("2026-11-15", "propia", 1, 81.5),
      m("2026-11-10", "nutricionista", 1, 84),
    ];
    const [cintura, brazo] = siteSummaries(sites, rows);
    expect(cintura!.name).toBe("Cintura");
    expect(cintura!.latest.propia).toMatchObject({ valueCm: 81.5, deltaCm: -0.5 });
    expect(cintura!.latest.nutricionista).toMatchObject({ valueCm: 84, deltaCm: null });
    expect(cintura!.series).toEqual([
      { date: "2026-11-01", propia: 82, nutricionista: null },
      { date: "2026-11-10", propia: null, nutricionista: 84 },
      { date: "2026-11-15", propia: 81.5, nutricionista: null },
    ]);
    // Punto activo sin datos: aparece vacío.
    expect(brazo!.latest).toEqual({ propia: null, nutricionista: null });
  });

  it("AC 4: un punto desactivado con historial sigue en la lectura; sin historial, no", () => {
    expect(siteSummaries(sites, []).map((s) => s.name)).toEqual(["Cintura", "Brazo"]);
    const withHistory = siteSummaries(sites, [m("2026-10-01", "propia", 3, 58)]);
    expect(withHistory.map((s) => s.name)).toEqual(["Cintura", "Brazo", "Muslo"]);
    expect(withHistory[2]!.active).toBe(false);
    expect(withHistory[2]!.latest.propia!.valueCm).toBe(58);
  });
});

describe("formSites — el formulario solo muestra puntos activos (AC 4)", () => {
  it("oculta el desactivado y ordena por sort", () => {
    expect(formSites(sites).map((s) => s.name)).toEqual(["Cintura", "Brazo"]);
  });
});

describe("groupSessions — una sesión = (fecha, fuente)", () => {
  it("agrupa los valores por punto, descendente", () => {
    const rows = [
      m("2026-11-01", "propia", 1, 82),
      m("2026-11-01", "propia", 2, 35),
      m("2026-11-01", "nutricionista", 1, 84),
      m("2026-12-01", "propia", 1, 80),
    ];
    const out = groupSessions(rows);
    expect(out.map((s) => `${s.date}·${s.source}`)).toEqual([
      "2026-12-01·propia",
      "2026-11-01·propia",
      "2026-11-01·nutricionista",
    ]);
    expect(out[1]!.values).toEqual({ 1: 82, 2: 35 });
  });
});

describe("prefillValues / lastSource — defaults del formulario", () => {
  const rows = [
    m("2026-11-01", "propia", 1, 82),
    m("2026-11-01", "propia", 2, 35),
    m("2026-11-20", "nutricionista", 1, 84),
    m("2026-11-25", "propia", 1, 81),
  ];

  it("precarga el último valor de ESA fuente por punto activo", () => {
    expect(prefillValues(sites, rows, "propia")).toEqual({ 1: 81, 2: 35 });
    expect(prefillValues(sites, rows, "nutricionista")).toEqual({ 1: 84, 2: null });
  });

  it("la fuente por defecto es la última usada; sin datos, propia", () => {
    expect(lastSource(rows)).toBe("propia");
    expect(lastSource([m("2026-12-01", "nutricionista", 1, 80)])).toBe("nutricionista");
    expect(lastSource([])).toBe("propia");
  });
});

describe("perimeterChanges — contexto de IA (F30 Fase 2)", () => {
  const rows = [
    m("2026-10-20", "propia", 1, 83),
    m("2026-11-01", "propia", 1, 82),
    m("2026-11-01", "nutricionista", 1, 85),
    m("2026-11-20", "propia", 1, 81.2),
    m("2026-11-20", "propia", 2, 35),
    m("2026-12-05", "propia", 1, 80.9),
  ];

  it("desde la visita: último valor vs el último de la MISMA fuente en o antes de la visita", () => {
    const out = perimeterChanges(sites, rows, { since: "2026-11-01" });
    // Solo lo medido después de la visita; el nutricionista no ha vuelto a medir.
    expect(out).toEqual([
      {
        siteId: 1,
        name: "Cintura",
        source: "propia",
        latest: { date: "2026-12-05", valueCm: 80.9 },
        ref: { date: "2026-11-01", valueCm: 82 },
        deltaCm: -1.1,
      },
      {
        siteId: 2,
        name: "Brazo",
        source: "propia",
        latest: { date: "2026-11-20", valueCm: 35 },
        ref: null,
        deltaCm: null,
      },
    ]);
  });

  it("sin visita de referencia: vs la anterior de la misma fuente", () => {
    const out = perimeterChanges(sites, rows, { since: null });
    const cinturaNutri = out.find((c) => c.siteId === 1 && c.source === "nutricionista")!;
    expect(cinturaNutri.deltaCm).toBeNull();
    const cinturaPropia = out.find((c) => c.siteId === 1 && c.source === "propia")!;
    expect(cinturaPropia.ref).toEqual({ date: "2026-11-20", valueCm: 81.2 });
    expect(cinturaPropia.deltaCm).toBe(-0.3);
  });

  it("`from` deja fuera lo que no se ha medido en la ventana", () => {
    const out = perimeterChanges(sites, rows, { since: null, from: "2026-11-25" });
    expect(out.map((c) => `${c.siteId}·${c.source}`)).toEqual(["1·propia"]);
    expect(perimeterChanges(sites, rows, { since: null, from: "2026-12-06" })).toEqual([]);
  });
});
