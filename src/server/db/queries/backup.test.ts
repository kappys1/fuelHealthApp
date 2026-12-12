import { beforeAll, describe, expect, it } from "vitest";
import {
  DEFAULT_MEASURE_SITES,
  bodyMeasureSiteImportRow,
  bodyMeasurementImportRow,
  bloatEventImportRow,
  dayImportRow,
  flexibleMealImportRow,
  mealEntryImportRow,
  planOptionImportRow,
  trainingSessionImportRow,
} from "./backup-map";

async function importParser() {
  process.env.DATABASE_URL ??= "postgresql://test:test@localhost/test";
  return (await import("./backup")).parseImport;
}

function emptyV2Data() {
  return {
    dietVersions: [],
    planOptions: [],
    days: [],
    bloatEvents: [],
    mealEntries: [],
    flexibleMeals: [],
    healthMetrics: [],
    workouts: [],
    medMeasurements: [],
    favorites: [],
    products: [],
    dayTemplates: [],
    settings: [],
    chatThreads: [],
    chatMessages: [],
    trainingPlans: [],
    trainingSessions: [],
    performanceMarks: [],
    markEntries: [],
  };
}

/*
  Round-trip export → restore de una entrada con base+cantidad (F06, AC6).
  El export vuelca la fila tal cual (select *); el restore la reinserta vía
  mealEntryImportRow. Aquí verificamos que los campos de base sobreviven el
  round-trip sin pérdida, y que un export previo a F06 (sin esos campos) degrada
  a entrada fija (base null) en vez de romper.
*/
describe("mealEntryImportRow — round-trip de base+cantidad (AC6)", () => {
  it("conserva grams + base inmutable de una entrada escalable", () => {
    const exported = {
      id: 42,
      date: "2026-07-14",
      meal: "comida",
      name: "Arroz",
      kcal: 312,
      prot: 8,
      carb: 64,
      fat: 1.6,
      source: "plan",
      photoUrl: null,
      grams: 240,
      unit: "ml",
      baseG: 150,
      baseKcal: 195,
      baseProt: 5,
      baseCarb: 40,
      baseFat: 1,
      clientMutationId: "90d0a527-c90f-4b5d-88ea-cf49d8f2279b",
      clientMutationIndex: 2,
      createdAt: "2026-07-14T12:00:00.000Z",
    };
    const row = mealEntryImportRow(exported);
    expect(row.name).toBe("Arroz");
    expect(row.grams).toBe(240);
    expect(row.unit).toBe("ml");
    expect(row.baseG).toBe(150);
    expect(row.baseKcal).toBe(195);
    expect(row.baseProt).toBe(5);
    expect(row.baseCarb).toBe(40);
    expect(row.baseFat).toBe(1);
    expect(row.clientMutationId).toBe(exported.clientMutationId);
    expect(row.clientMutationIndex).toBe(2);
    // macros actuales intactas
    expect(row.kcal).toBe(312);
    expect(row.prot).toBe(8);
  });

  it("conserva los milisegundos cuando Drizzle entrega createdAt como Date", () => {
    const createdAt = new Date("2026-07-20T16:25:44.970Z");
    const row = mealEntryImportRow({
      date: "2026-07-20",
      meal: "merienda",
      name: "Pan integral",
      kcal: 142,
      prot: 7,
      carb: 22,
      fat: 2,
      source: "manual",
      createdAt,
    });

    expect(row.createdAt).not.toBe(createdAt);
    expect(row.createdAt.toISOString()).toBe("2026-07-20T16:25:44.970Z");
  });

  it("un export previo a F06 (sin campos base) degrada a entrada fija (null)", () => {
    const legacy = {
      date: "2026-06-01",
      meal: "cena",
      name: "Café con leche",
      kcal: 70,
      prot: 6.4,
      carb: 9.5,
      fat: 0.4,
      source: "manual",
      photoUrl: null,
      createdAt: "2026-06-01T20:00:00.000Z",
    };
    const row = mealEntryImportRow(legacy);
    expect(row.grams).toBeNull();
    expect(row.unit).toBe("g");
    expect(row.baseG).toBeNull();
    expect(row.baseKcal).toBeNull();
    expect(row.clientMutationId).toBeNull();
    expect(row.clientMutationIndex).toBeNull();
    expect(row.kcal).toBe(70); // macros preservadas
  });
});

/*
  Round-trip export → restore de una opción de plan CON variantes (F08, AC5). El
  export vuelca la fila tal cual (select *, jsonb `variants` ya parseado); el restore
  la reinserta vía planOptionImportRow remapeando la FK a diet_versions. Un export
  previo a F08 (sin `variants`) degrada a opción normal ([]) en vez de romper.
*/
describe("planOptionImportRow — round-trip de variantes (F08, AC5)", () => {
  it("conserva unidad + variantes y remapea la FK", () => {
    const exported = {
      id: 7,
      dietVersionId: 3,
      meal: "comida",
      grp: "Proteína",
      name: "Carne magra (pollo/pavo/ternera/cerdo)",
      baseG: 210,
      unit: "ud",
      kcal: 231,
      prot: 46,
      carb: 0,
      fat: 5,
      variants: [
        { nombre: "Pollo", kcal: 231, prot: 46, carb: 0, fat: 5 },
        { nombre: "Pavo", kcal: 225, prot: 47, carb: 0, fat: 4 },
        { nombre: "Ternera", kcal: 260, prot: 44, carb: 0, fat: 9 },
        { nombre: "Cerdo", kcal: 305, prot: 43, carb: 0, fat: 14 },
      ],
      sort: 12,
    };
    const row = planOptionImportRow(exported, 99); // 99 = nuevo id de la versión
    expect(row.dietVersionId).toBe(99);
    expect(row.name).toBe("Carne magra (pollo/pavo/ternera/cerdo)");
    expect(row.baseG).toBe(210);
    expect(row.unit).toBe("ud");
    expect(row.sort).toBe(12);
    expect(row.variants).toHaveLength(4);
    expect(row.variants[3]).toEqual({
      nombre: "Cerdo",
      kcal: 305,
      prot: 43,
      carb: 0,
      fat: 14,
    });
  });

  it("AC10: un export previo a F19 usa g y sin `variants` queda normal", () => {
    const legacy = {
      dietVersionId: 1,
      meal: "cena",
      grp: "Verdura",
      name: "Ensalada",
      baseG: null,
      kcal: 60,
      prot: 3,
      carb: 8,
      fat: 1,
      sort: 0,
    };
    const row = planOptionImportRow(legacy, 1);
    expect(row.variants).toEqual([]);
    expect(row.baseG).toBeNull();
    expect(row.unit).toBe("g");
    expect(row.kcal).toBe(60);
  });
});

describe("bloatEventImportRow — round-trip temporal", () => {
  it("conserva fecha, hora local y severidad", () => {
    const row = bloatEventImportRow({
      id: 3,
      date: "2026-07-20",
      severity: "moderada",
      occurredAt: "20:10:00",
      createdAt: "2026-07-20T18:10:00.000Z",
    });
    expect(row.date).toBe("2026-07-20");
    expect(row.severity).toBe("moderada");
    expect(row.occurredAt).toBe("20:10:00");
    expect(row.createdAt.toISOString()).toBe("2026-07-20T18:10:00.000Z");
  });
});

describe("flexibleMealImportRow — round-trip F16", () => {
  it("conserva fecha local, momento y timestamp", () => {
    const row = flexibleMealImportRow({
      date: "2026-07-25",
      meal: "cena",
      createdAt: "2026-07-25T18:30:00.000Z",
    });
    expect(row.date).toBe("2026-07-25");
    expect(row.meal).toBe("cena");
    expect(row.createdAt.toISOString()).toBe("2026-07-25T18:30:00.000Z");
  });
});

/*
  F26 Fase 2 · AC11. Los tres campos de la sesión adaptada viven en `days`, así
  que el round-trip export → restore tiene que transportarlos — y un backup
  anterior a F26 tiene que seguir restaurándose sin ellos.
*/
describe("dayImportRow — round-trip de la sesión adaptada (F26, AC11)", () => {
  it("conserva contenido, motivo y marca de tiempo", () => {
    const exported = {
      date: "2026-08-18",
      weight: 92.1,
      waterL: 2.5,
      bodyFatPct: null,
      sessionLabel: "T3 · Fuerza + Gimnásticos",
      sessionKcal: 620,
      sessionRef: 12,
      phase: null,
      bloat: "leve",
      notes: "hombro tocado",
      adaptedSession: "**Fuerza**\nPeso muerto 5x5\n\n**Metcon**\nRemo 3x500 m",
      adaptedReason: "hombro derecho",
      adaptedAt: "2026-08-18T07:32:10.000Z",
    };
    const row = dayImportRow(exported);

    expect(row.adaptedSession).toBe(exported.adaptedSession);
    expect(row.adaptedReason).toBe("hombro derecho");
    expect(row.adaptedAt).toBeInstanceOf(Date);
    expect(row.adaptedAt?.toISOString()).toBe(exported.adaptedAt);
    // Y el resto del día sigue intacto (no se pierde nada por el camino).
    expect(row).toMatchObject({
      date: "2026-08-18",
      weight: 92.1,
      sessionLabel: "T3 · Fuerza + Gimnásticos",
      sessionRef: 12,
      notes: "hombro tocado",
    });
  });

  it("un backup anterior a F26 restaura el día sin adaptada, no rompe", () => {
    const row = dayImportRow({
      date: "2026-07-01",
      weight: 93,
      sessionLabel: "T1 · Halterofilia + WOD",
    });
    expect(row.adaptedSession).toBeNull();
    expect(row.adaptedReason).toBeNull();
    expect(row.adaptedAt).toBeNull();
    expect(row.weight).toBe(93);
  });

  it("un día con adaptada vacía se restaura como día sin adaptada", () => {
    const row = dayImportRow({
      date: "2026-08-01",
      adaptedSession: null,
      adaptedReason: null,
      adaptedAt: null,
    });
    expect(row.adaptedAt).toBeNull();
  });
});

describe("parseImport — preflight destructivo", () => {
  // La primera carga de ./backup (drizzle, neon, schema) cuesta 2-3 s con la suite
  // en paralelo y a veces superaba los 5 s del test que la pagaba. Se carga UNA vez
  // aquí, con margen propio, y los tests miden solo la validación.
  let parseImport: Awaited<ReturnType<typeof importParser>>;
  beforeAll(async () => {
    parseImport = await importParser();
  }, 30_000);

  it("exige identidad y versión de Fuelboard", async () => {
    expect(() => parseImport({ data: {} })).toThrow(/export de Fuelboard válido/);
    expect(() => parseImport({ app: "otra-app", version: 2, data: {} })).toThrow(
      /export de Fuelboard válido/,
    );
  });

  it("rechaza un export v2 truncado aunque conserve identidad y versión", async () => {
    expect(() =>
      parseImport({ app: "fuelboard", version: 2, data: {} }),
    ).toThrow(/export de Fuelboard válido/);
  });

  it("acepta v1 completo y añade las tablas posteriores vacías", async () => {
    const { bloatEvents, flexibleMeals, ...v1Data } = emptyV2Data();
    void bloatEvents;
    void flexibleMeals;
    expect(parseImport({ app: "fuelboard", version: 1, data: v1Data }).bloatEvents).toEqual(
      [],
    );
    expect(parseImport({ app: "fuelboard", version: 1, data: v1Data }).flexibleMeals).toEqual(
      [],
    );
  });

  it("acepta v2 sin flexibles y restaura cero marcadores", async () => {
    const { flexibleMeals, ...v2Data } = emptyV2Data();
    void flexibleMeals;
    expect(
      parseImport({ app: "fuelboard", version: 2, data: v2Data }).flexibleMeals,
    ).toEqual([]);
  });

  it("rechaza extra, duplicados y FK huérfana en marcadores flexibles", async () => {
    const base = {
      ...emptyV2Data(),
      days: [{ date: "2026-07-25" }],
    };
    expect(() =>
      parseImport({
        app: "fuelboard",
        version: 3,
        data: {
          ...base,
          flexibleMeals: [{ date: "2026-07-25", meal: "extra" }],
        },
      }),
    ).toThrow(/flexibleMeals\[0\]\.meal/);
    expect(() =>
      parseImport({
        app: "fuelboard",
        version: 3,
        data: {
          ...base,
          flexibleMeals: [
            { date: "2026-07-25", meal: "cena" },
            { date: "2026-07-25", meal: "cena" },
          ],
        },
      }),
    ).toThrow(/flexibleMeals\[1\]\.meal/);
    expect(() =>
      parseImport({
        app: "fuelboard",
        version: 3,
        data: {
          ...base,
          flexibleMeals: [{ date: "2026-07-26", meal: "cena" }],
        },
      }),
    ).toThrow(/flexibleMeals\[0\]\.date/);
  });

  it("rechaza fechas inválidas antes de mostrar la vista previa", async () => {
    expect(() =>
      parseImport({
        app: "fuelboard",
        version: 2,
        data: { ...emptyV2Data(), days: [{ date: "not-a-date" }] },
      }),
    ).toThrow(/days\[0\]\.date/);
  });

  it("rechaza relaciones huérfanas antes de tocar la base", async () => {
    expect(() =>
      parseImport({
        app: "fuelboard",
        version: 2,
        data: {
          ...emptyV2Data(),
          mealEntries: [
            {
              id: 1,
              date: "2026-07-20",
              meal: "comida",
              name: "Arroz",
              kcal: 200,
              prot: 4,
              carb: 42,
              fat: 1,
              source: "manual",
            },
          ],
        },
      }),
    ).toThrow(/mealEntries\[0\]\.date/);
  });
});

describe("trainingSessionImportRow — round-trip F20 (AC15)", () => {
  const base = {
    planId: 4,
    key: "S1",
    nombre: "Halterofilia",
    tipo: "fuerza",
    contenido: "Snatch",
    kcalMin: 200,
    kcalMax: 300,
    duracionMin: 60,
    sort: 0,
  };

  it("conserva una franja explícita", () => {
    expect(trainingSessionImportRow({ ...base, franja: "mañana" }).franja).toBe(
      "mañana",
    );
  });

  it("restaura null cuando el export anterior no tenía franja", () => {
    expect(trainingSessionImportRow(base).franja).toBeNull();
  });
});

/*
  F30 · AC 7: export → restore deja body_measure_sites y body_measurements
  idénticas. El export vuelca `select *`; el restore reinserta vía los mapeos puros
  conservando ids y FK. Un backup anterior a F30 repone los puntos por defecto.
*/
describe("perímetros — round-trip export/restore (F30, AC 7)", () => {
  let parseImport: Awaited<ReturnType<typeof importParser>>;
  beforeAll(async () => {
    parseImport = await importParser();
  }, 30_000);

  const createdAt = new Date("2026-12-12T08:15:30.123Z");
  const sitesExport = [
    { id: 1, name: "Cintura (ombligo)", sort: 0, active: true, createdAt },
    { id: 4, name: "Cadera", sort: 1, active: false, createdAt },
  ];
  const measurementsExport = [
    { id: 10, date: "2026-12-01", source: "propia", siteId: 1, valueCm: 81.5, note: null, createdAt },
    { id: 11, date: "2026-12-01", source: "nutricionista", siteId: 4, valueCm: 96, note: "con cinta", createdAt },
  ];
  const v4 = (data: Record<string, unknown[]>) => ({
    app: "fuelboard",
    version: 4,
    data: { ...emptyV2Data(), bodyMeasureSites: sitesExport, bodyMeasurements: measurementsExport, ...data },
  });

  it("los mapeos reproducen las filas exportadas campo a campo", () => {
    expect(sitesExport.map(bodyMeasureSiteImportRow)).toEqual(sitesExport);
    expect(measurementsExport.map(bodyMeasurementImportRow)).toEqual(measurementsExport);
    // Copia el Date (no comparte referencia) y conserva los milisegundos.
    expect(bodyMeasureSiteImportRow(sitesExport[0]!).createdAt).not.toBe(createdAt);
  });

  it("un export v4 pasa el preflight con las dos tablas intactas", () => {
    const data = parseImport(v4({}));
    expect(data.bodyMeasureSites).toEqual(sitesExport);
    expect(data.bodyMeasurements).toEqual(measurementsExport);
  });

  it("un backup anterior a F30 restaura los tres puntos por defecto y cero medidas", () => {
    const data = parseImport({ app: "fuelboard", version: 3, data: emptyV2Data() });
    expect(data.bodyMeasureSites.map((r) => r.name)).toEqual(
      DEFAULT_MEASURE_SITES.map((r) => r.name),
    );
    expect(data.bodyMeasurements).toEqual([]);
  });

  it("rechaza fuente inválida, punto huérfano y sesión duplicada", () => {
    const bad = (row: Record<string, unknown>) =>
      v4({ bodyMeasurements: [{ ...measurementsExport[0]!, ...row }] });
    expect(() => parseImport(bad({ source: "bascula" }))).toThrow(/bodyMeasurements\[0\]\.source/);
    expect(() => parseImport(bad({ siteId: 99 }))).toThrow(/bodyMeasurements\[0\]\.siteId/);
    expect(() => parseImport(bad({ valueCm: null }))).toThrow(/bodyMeasurements\[0\]\.valueCm/);
    expect(() =>
      parseImport(
        v4({
          bodyMeasurements: [measurementsExport[0]!, { ...measurementsExport[0]!, id: 12 }],
        }),
      ),
    ).toThrow(/bodyMeasurements\[1\]\.siteId/);
  });
});
