import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  time,
  timestamp,
  unique,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { PlanVariant } from "@/lib/macros";

/*
  Esquema Fuelboard — fuente de verdad: docs/specs/03-DATOS.md §1.
  Convenciones:
  - kcal: enteras (integer). Macros (prot/carb/fat): real (guardar 1 decimal OK).
  - Claves de día: `date` en modo string 'YYYY-MM-DD' (Europe/Madrid) — ver lib/dates.
  - `days` y `health_metrics` van separados a propósito (manual vs importado);
    la vista efectiva los fusiona con precedencia health_metrics > days.
*/

// ── Enumeraciones fijas (03-DATOS §1/§2) ──
export const mealEnum = pgEnum("meal", [
  "almuerzo",
  "comida",
  "merienda",
  "cena",
  "extra",
]);

export const grpEnum = pgEnum("grp", [
  "Verdura",
  "Hidratos",
  "Proteína",
  "Grasa",
  "Otros",
  "Opción única",
]);

// Normal se representa como null en BD (03-DATOS §2); el valor 'normal' se
// mantiene en el enum por compatibilidad con §1.
export const phaseEnum = pgEnum("phase", [
  "normal",
  "carga",
  "competicion",
  "recuperacion",
]);

export const bloatEnum = pgEnum("bloat", [
  "ninguna",
  "leve",
  "moderada",
  "alta",
]);

export const mealSourceEnum = pgEnum("meal_source", [
  "plan",
  "foto",
  "manual",
  "ia",
  "fav",
  "plantilla",
]);

export const healthSourceEnum = pgEnum("health_source", ["endpoint", "csv"]);

// Origen del dato de un producto (F07). 'etiqueta' = leído de la tabla nutricional
// del envase (F-IA-11, la fuente autorizada); 'manual' = tecleado a mano; 'estimado'
// = adivinado por la IA (F-IA-3, ✨ inline o método Describir — ojímetro, no etiqueta;
// F10); 'legacy' = migrado de los antiguos favorites (foto congelada de una
// estimación, badge «antiguo» → se asciende re-fotografiando).
export const productSourceEnum = pgEnum("product_source", [
  "etiqueta",
  "manual",
  "estimado",
  "legacy",
]);

// Unidad de VISUALIZACIÓN del producto (F10 · Alcance C). Solo etiqueta: la cantidad
// escala 1:1 (densidad ≈ 1), scaleMacros/entryBaseFields (F06) NO cambian. 'ud' con
// baseG vacío = fijo por unidad. Default 'g' (backfill implícito de los existentes).
export const productUnitEnum = pgEnum("product_unit", ["g", "ml", "ud"]);

export const chatRoleEnum = pgEnum("chat_role", ["user", "assistant"]);

// Tipo de sesión de entrenamiento (doc 10 B1) — GENÉRICO (cualquier deporte);
// `key`/`nombre` son libres (T1-T6 en The Progrm, "Series umbral" en running…).
export const trainingTipoEnum = pgEnum("training_tipo", [
  "fuerza",
  "halterofilia",
  "gimnasticos",
  "metabolico",
  "aerobico",
  "mixto",
  "descanso",
  "otro",
]);

export const trainingSourceEnum = pgEnum("training_source", [
  "pdf",
  "foto",
  "texto",
]);

// Tipo de medida de una marca de rendimiento (F03 · marcas). Fija la DIRECCIÓN de
// "mejor" (peso/reps/distancia → más es mejor; tiempo → menos es mejor) y la unidad
// por defecto. Debe coincidir 1:1 con MEASURE_TYPES en src/lib/marks.ts.
export const markMeasureEnum = pgEnum("mark_measure", [
  "weight",
  "time",
  "reps",
  "distance",
]);

// ── diet_versions ──
export const dietVersions = pgTable("diet_versions", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  effectiveFrom: date("effective_from", { mode: "string" }).notNull(),
  kcalTarget: integer("kcal_target").notNull(),
  protTarget: real("prot_target").notNull(),
  carbTarget: real("carb_target"),
  fatTarget: real("fat_target"),
  note: text(),
});

// ── plan_options ──
export const planOptions = pgTable("plan_options", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  dietVersionId: integer("diet_version_id")
    .notNull()
    .references(() => dietVersions.id, { onDelete: "cascade" }),
  meal: mealEnum().notNull(),
  grp: grpEnum().notNull(),
  name: text().notNull(),
  baseG: integer("base_g"),
  // Unidad de visualización de la ración pautada (F19). Escala 1:1: no altera
  // factor = cantidad/baseG ni se propaga a meal_entries.
  unit: productUnitEnum().notNull().default("g"),
  kcal: integer().notNull(),
  prot: real().notNull(),
  carb: real().notNull(),
  fat: real().notNull(),
  // Variantes intercambiables de la opción (F08): alimentos con macros distintas
  // que comparten el hueco/gramos de la pauta ("carne magra: pollo/pavo/…"). Lista
  // vacía = opción normal. Migración aditiva; los campos planos = 1ª variante.
  variants: jsonb().$type<PlanVariant[]>().notNull().default([]),
  sort: integer().notNull().default(0),
});

// ── days (métricas manuales del día) ──
export const days = pgTable("days", {
  date: date({ mode: "string" }).primaryKey(),
  weight: real(),
  waterL: real("water_l"),
  bodyFatPct: real("body_fat_pct"),
  sessionLabel: text("session_label"),
  sessionKcal: integer("session_kcal"),
  // Sesión real del plan de entreno importado (doc 10 B1). Se conserva junto a
  // sessionLabel/sessionKcal (label desnormalizado). onDelete "set null": borrar
  // un plan NUNCA borra datos del día (los días son sagrados, principio 7).
  sessionRef: integer("session_ref").references(() => trainingSessions.id, {
    onDelete: "set null",
  }),
  phase: phaseEnum(),
  bloat: bloatEnum(),
  notes: text(),
  /*
    Sesión adaptada del día (F26 Fase 2). Vive AQUÍ y no en `training_sessions`:
    el plan de The Progrm es la fuente de verdad y sigue intacto, así se
    distingue «cambió el programa» de «cambié yo por el hombro». 1:1 con el día
    → columnas, no tabla nueva. `adaptedReason` es texto libre y NO implica
    lesión (puede ser «sobrecarga» o «solo 40 min»).
  */
  adaptedSession: text("adapted_session"),
  adaptedReason: text("adapted_reason"),
  adaptedAt: timestamp("adapted_at", { withTimezone: true }),
});

// ── bloat_events (marcadores temporales del día) ──
// `days.bloat` se mantiene como resumen legacy. Esta tabla añade la hora real y
// permite varios marcadores sin inventar timestamps para registros antiguos.
export const bloatEvents = pgTable(
  "bloat_events",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    date: date({ mode: "string" })
      .notNull()
      .references(() => days.date, { onDelete: "cascade" }),
    severity: bloatEnum().notNull(),
    occurredAt: time("occurred_at", { precision: 0 }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [unique("bloat_events_date_time_unique").on(t.date, t.occurredAt)],
);

// ── meal_entries ──
export const mealEntries = pgTable(
  "meal_entries",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    date: date({ mode: "string" })
      .notNull()
      .references(() => days.date, { onDelete: "cascade" }),
    meal: mealEnum().notNull(),
    name: text().notNull(),
    kcal: integer().notNull(),
    prot: real().notNull(),
    carb: real().notNull(),
    fat: real().notNull(),
    source: mealSourceEnum().notNull(),
    photoUrl: text("photo_url"),
    // Gramos como dato de primera clase (F06): cantidad actual + base inmutable de
    // referencia para reescalar macros/kcal (factor = grams / baseG).
    grams: integer(),
    // Unidad de visualización de grams/baseG (F19, enmienda de uso real). No cambia
    // el escalado 1:1; evita que una entrada nacida en ml/ud vuelva a rotularse g.
    unit: productUnitEnum().notNull().default("g"),
    baseG: integer("base_g"),
    baseKcal: integer("base_kcal"),
    baseProt: real("base_prot"),
    baseCarb: real("base_carb"),
    baseFat: real("base_fat"),
    // Un lote offline comparte id y usa el índice estable de cada entrada. La pareja
    // hace idempotente un replay tras perder la respuesta del servidor.
    clientMutationId: text("client_mutation_id"),
    clientMutationIndex: integer("client_mutation_index"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("meal_entries_client_mutation_item_unique").on(
      t.clientMutationId,
      t.clientMutationIndex,
    ),
  ],
);

// ── flexible_meals (F16) ──
// El marcador pertenece a fecha+momento. `prevista|real` NO se guarda: se deriva
// cruzando estas filas con meal_entries. `extra` queda fuera también a nivel BD.
export const flexibleMeals = pgTable(
  "flexible_meals",
  {
    date: date({ mode: "string" })
      .notNull()
      .references(() => days.date, { onDelete: "cascade" }),
    meal: mealEnum().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.date, t.meal] }),
    check("flexible_meals_meal_check", sql`${t.meal} <> 'extra'`),
  ],
);

// ── health_metrics (importado de Apple Health) ──
export const healthMetrics = pgTable("health_metrics", {
  date: date({ mode: "string" }).primaryKey(),
  steps: integer(),
  activeKcal: integer("active_kcal"),
  basalKcal: integer("basal_kcal"),
  hrvMs: real("hrv_ms"),
  sleepH: real("sleep_h"),
  restingHr: integer("resting_hr"),
  vo2max: real(),
  waterL: real("water_l"),
  weight: real(),
  bodyFatPct: real("body_fat_pct"),
  // Catch-all de métricas de Apple Health que no modelamos como columnas (masa
  // magra, tiempo de ejercicio, SpO2, frecuencia respiratoria, temperatura de
  // muñeca, etc.): se guardan TODAS para que el coach/chat/entrenador (fases
  // siguientes) puedan usarlas aunque hoy no se muestren. Clave = nombre HAE
  // normalizado; valor = agregado del día.
  extra: jsonb().$type<Record<string, number>>(),
  source: healthSourceEnum().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ── workouts ──
export const workouts = pgTable("workouts", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  date: date({ mode: "string" }).notNull(),
  type: text().notNull(),
  durationMin: integer("duration_min"),
  avgHr: integer("avg_hr"),
  activeKcal: integer("active_kcal"),
});

// ── med_measurements ──
export const medMeasurements = pgTable("med_measurements", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  date: date({ mode: "string" }).notNull(),
  fatKg: real("fat_kg"),
  muscleKg: real("muscle_kg"),
  weightKg: real("weight_kg"),
});

// ── favorites ──
export const favorites = pgTable(
  "favorites",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    meal: mealEnum().notNull(),
    name: text().notNull(),
    kcal: integer().notNull(),
    prot: real().notNull(),
    carb: real().notNull(),
    fat: real().notNull(),
  },
  (t) => [unique("favorites_meal_name_unique").on(t.meal, t.name)],
);

// ── products (F07 · evoluciona favorites) ──
// Un único concepto "producto": editable, AGNÓSTICO de comida, con macros por base
// de gramos (baseG, típicamente 100 g de la etiqueta) que REESCALAN al añadirlo
// (reusa scaleMacros/entryBaseFields de F06). baseG null/0 = fijo (por unidad, sin
// stepper). `pinned` marca los que salen como chips de acceso rápido en el sheet.
// Editar un producto NO reescribe entradas ya registradas (macros horneadas por día).
export const products = pgTable("products", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull().unique(),
  baseG: integer("base_g"),
  baseKcal: integer("base_kcal").notNull(),
  baseProt: real("base_prot").notNull(),
  baseCarb: real("base_carb").notNull(),
  baseFat: real("base_fat").notNull(),
  grupo: grpEnum(),
  source: productSourceEnum().notNull(),
  // Unidad de visualización (F10 · Alcance C): rótulo del baseG y del stepper. Solo
  // etiqueta (escala 1:1). Default 'g' → backfill implícito de productos previos.
  unit: productUnitEnum().notNull().default("g"),
  pinned: boolean().notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ── day_templates ──
export interface TemplateItem {
  meal: (typeof mealEnum.enumValues)[number];
  name: string;
  kcal: number;
  prot: number;
  carb: number;
  fat: number;
}

export const dayTemplates = pgTable("day_templates", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull().unique(),
  items: jsonb().$type<TemplateItem[]>().notNull(),
});

// ── chat_threads / chat_messages ──
export const chatThreads = pgTable("chat_threads", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  title: text().notNull(),
  // Resumen cacheado de los mensajes anteriores a los últimos 12 (F-IA-8 §6).
  summary: text(),
  // Nº de mensajes que cubre el resumen cacheado (para invalidarlo por lotes).
  summaryMsgCount: integer("summary_msg_count").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const chatMessages = pgTable("chat_messages", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  threadId: integer("thread_id")
    .notNull()
    .references(() => chatThreads.id, { onDelete: "cascade" }),
  role: chatRoleEnum().notNull(),
  // Identificador estable del turno enviado por el cliente. Permite recuperar una
  // respuesta tras perder el stream sin duplicar preguntas ni respuestas.
  turnId: text("turn_id"),
  content: text().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
}, (t) => [
  unique("chat_messages_turn_role_unique").on(t.turnId, t.role),
  index("chat_messages_thread_created_idx").on(t.threadId, t.createdAt),
]);

// ── settings (key/value jsonb: lastExport, prefs de tema, etc.) ──
export const settings = pgTable("settings", {
  key: text().primaryKey(),
  value: jsonb().notNull(),
});

// ── training_plans / training_sessions (doc 10 B1) ──
// Semana de entrenamiento importada (PDF/foto/texto). `validFrom/validTo` acotan
// el periodo (null = abierta); la sesión de cada día se referencia desde
// days.sessionRef. Agnóstico de deporte (ver trainingTipoEnum).
export const trainingPlans = pgTable("training_plans", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  importedAt: timestamp("imported_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  programa: text().notNull(),
  etiqueta: text().notNull(),
  validFrom: date("valid_from", { mode: "string" }).notNull(),
  validTo: date("valid_to", { mode: "string" }),
  source: trainingSourceEnum().notNull(),
  importRequestId: text("import_request_id").unique(),
  importFingerprint: text("import_fingerprint"),
});

export const trainingSessions = pgTable("training_sessions", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  planId: integer("plan_id")
    .notNull()
    .references(() => trainingPlans.id, { onDelete: "cascade" }),
  key: text().notNull(),
  nombre: text().notNull(),
  tipo: trainingTipoEnum().notNull(),
  contenido: text().notNull(),
  kcalMin: integer("kcal_min"),
  kcalMax: integer("kcal_max"),
  duracionMin: integer("duracion_min"),
  franja: text(),
  sort: integer().notNull().default(0),
}, (t) => [
  check(
    "training_sessions_franja_check",
    sql`${t.franja} is null or ${t.franja} in ('mañana', 'tarde')`,
  ),
]);

// ── performance_marks / mark_entries (F03 · marcas / registros de rendimiento) ──
// Marca agnóstica de deporte (nombre libre, sin catálogo): 1RM sentadilla, Fran
// (tiempo), 5k, dominadas máximas… `measureType` fija dirección de "mejor" + unidad.
// "Última" y "mejor" NO se guardan: se derivan en lectura (lib/marks.ts) → sin
// desincronización. Para el tiempo, `value` se guarda en SEGUNDOS.
export const performanceMarks = pgTable("performance_marks", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  measureType: markMeasureEnum("measure_type").notNull(),
  unit: text().notNull(),
  // Familia OPCIONAL (F04 · migración 0005 aditiva): etiqueta libre para agrupar
  // (Snatch, Squat, Carrera…). Se CAPTURA ahora; el filtro/agrupación por familia
  // es futuro. null = sin familia. NO entra en el prompt de IA por ahora.
  family: text(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const markEntries = pgTable("mark_entries", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  markId: integer("mark_id")
    .notNull()
    .references(() => performanceMarks.id, { onDelete: "cascade" }),
  value: real().notNull(),
  // Día de la marca ('YYYY-MM-DD' Europe/Madrid vía lib/dates; nunca toISOString).
  recordedOn: date("recorded_on", { mode: "string" }).notNull(),
  note: text(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ── body_measure_sites / body_measurements (F30 · perímetros, migración 0022) ──
// Puntos de medida configurables (nombre + orden + activo). Nunca se borra un punto
// con mediciones: se desactiva y su historial se queda. La semilla (Cintura · Brazo ·
// Muslo) va en la migración 0022, idempotente.
export const BODY_MEASURE_SOURCES = ["propia", "nutricionista"] as const;

export const bodyMeasureSites = pgTable("body_measure_sites", {
  id: integer().primaryKey().generatedAlwaysAsIdentity(),
  name: text().notNull(),
  sort: integer().notNull().default(0),
  active: boolean().notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// Una sesión de medida = (fecha, fuente); una fila por punto medido. Principio 5:
// cada fuente se compara solo consigo misma (analytics/perimeters).
export const bodyMeasurements = pgTable(
  "body_measurements",
  {
    id: integer().primaryKey().generatedAlwaysAsIdentity(),
    // 'YYYY-MM-DD' Europe/Madrid vía lib/dates; nunca toISOString.
    date: date({ mode: "string" }).notNull(),
    source: text().notNull(),
    siteId: integer("site_id")
      .notNull()
      .references(() => bodyMeasureSites.id),
    valueCm: real("value_cm").notNull(),
    note: text(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    unique("body_measurements_date_source_site_unique").on(t.date, t.source, t.siteId),
    check(
      "body_measurements_source_check",
      sql`${t.source} in ('propia', 'nutricionista')`,
    ),
  ],
);
