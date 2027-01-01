import type { GrpKey, MealKey, PlanVariant } from "@/lib/macros";
import type { FlexibleMealKey } from "@/lib/flexible-meals";
import type { MeasureType } from "@/lib/marks";
import type { AthleteProfile, LesionReview } from "@/lib/profile";
import type {
  SessionFranja,
  TrainingByWeekday,
} from "@/lib/training-slot";
import type { MarkEntryDTO } from "@/server/db/queries/marks";
import type {
  DayDumpResult,
  DietImportResult,
  EstimateResult,
  LabelReadResult,
  PhotoResult,
  PlanOptionAiResult,
  TrainingImportResult,
  WodResult,
} from "@/server/ai/schemas";
import type { TrainingFormatOutcome, TrainingTipo } from "@/lib/training";
import type {
  CanonicalSessionFields,
  CanonicalSessionState,
  CanonicalTrainingUndo,
} from "@/lib/training-persistence";
import type { MedWithDelta } from "@/server/analytics/medDeltas";
import type {
  BodyMeasureSite,
  MeasureSource,
} from "@/server/analytics/perimeters";
import type { PerimetersData } from "@/server/db/queries/perimeters";
import type { MessageDTO, ThreadDTO } from "@/server/db/queries/chat";
import type {
  AdaptedSessionSnapshot as AdaptedSessionUndo,
  DayPatch,
  MedInput,
} from "@/server/db/queries/mutations";
import type { TodayPayload } from "@/server/db/queries/today";
import type { BloatEventDTO } from "@/server/db/queries/bloat";
import type { PlanOptionDTO } from "@/server/db/queries/plan";
import type {
  CoachMode,
  CoachReading,
} from "@/server/ai/coach-reading";
import { ApiError } from "@/lib/request-errors";

/*
  Fetchers tipados del cliente. Los errores del servidor (mensaje + status) se
  propagan como Error para que la UI los muestre (nunca fallo silencioso, 07 §4).
*/

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = `${body.error} (${res.status})`;
    } catch {
      /* respuesta no-JSON */
    }
    throw new ApiError(msg, res.status);
  }
  return res.json() as Promise<T>;
}

export interface PerimeterSessionInput {
  date: string;
  source: MeasureSource;
  values: { siteId: number; valueCm: number | null }[];
  original?: { date: string; source: MeasureSource };
}

export interface EntryInput {
  meal: MealKey;
  name: string;
  kcal: number;
  prot: number;
  carb: number;
  fat: number;
  source: string;
  photoUrl?: string | null;
  // Gramos como dato de primera clase (F06): base inmutable + cantidad al crear.
  grams?: number | null;
  unit?: "g" | "ml" | "ud";
  baseG?: number | null;
  baseKcal?: number | null;
  baseProt?: number | null;
  baseCarb?: number | null;
  baseFat?: number | null;
}

export interface ProductInput {
  name: string;
  baseG: number | null;
  baseKcal: number;
  baseProt: number;
  baseCarb: number;
  baseFat: number;
  grupo: GrpKey | null;
  source: "etiqueta" | "manual" | "estimado" | "legacy";
  unit: "g" | "ml" | "ud";
  pinned: boolean;
}

export interface PlanOptionInput {
  meal: MealKey;
  grp: GrpKey;
  name: string;
  baseG: number | null;
  unit: "g" | "ml" | "ud";
  kcal: number;
  prot: number;
  carb: number;
  fat: number;
  variants: PlanVariant[];
}

export const api = {
  getDay: (date: string) =>
    req<TodayPayload>(`/api/day?date=${encodeURIComponent(date)}`),

  patchDay: (date: string, patch: DayPatch) =>
    req<{ ok: true }>("/api/day", {
      method: "PATCH",
      body: JSON.stringify({ date, patch }),
    }),

  createBloatEvent: (input: {
    date: string;
    severity: "ninguna" | "leve" | "moderada" | "alta";
    occurredAt: string;
  }) =>
    req<{ event: BloatEventDTO }>("/api/bloat-events", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  updateBloatEvent: (
    id: number,
    patch: Partial<Pick<BloatEventDTO, "severity" | "occurredAt">>,
  ) =>
    req<{ event: BloatEventDTO }>(`/api/bloat-events/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteBloatEvent: (id: number) =>
    req<{ event: BloatEventDTO | null }>(`/api/bloat-events/${id}`, {
      method: "DELETE",
    }),

  addEntries: (date: string, entries: EntryInput[], clientMutationId?: string) =>
    req<{ entries: { id: number }[] }>("/api/entries", {
      method: "POST",
      body: JSON.stringify({ date, entries, clientMutationId }),
    }),

  updateEntry: (
    id: number,
    patch: Partial<Omit<EntryInput, "source" | "photoUrl">>,
  ) =>
    req<{ entry: unknown }>(`/api/entries/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteEntry: (id: number) =>
    req<{ entry: unknown }>(`/api/entries/${id}`, { method: "DELETE" }),

  setFlexibleMeal: (date: string, meal: FlexibleMealKey, marked: boolean) =>
    req<{ ok: true }>("/api/flexible-meals", {
      method: marked ? "PUT" : "DELETE",
      body: JSON.stringify({ date, meal }),
    }),

  copyYesterday: (date: string) =>
    req<{ copied: number; from: string }>("/api/entries/copy-yesterday", {
      method: "POST",
      body: JSON.stringify({ date }),
    }),

  // Productos (F07 · catálogo)
  createProduct: (p: ProductInput) =>
    req<{ id: number }>("/api/products", {
      method: "POST",
      body: JSON.stringify(p),
    }),

  updateProduct: (id: number, patch: Partial<ProductInput>) =>
    req<{ ok: true }>(`/api/products/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteProduct: (id: number) =>
    req<{ ok: true }>(`/api/products/${id}`, { method: "DELETE" }),

  toggleProductPin: (id: number) =>
    req<{ pinned: boolean }>(`/api/products/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ togglePin: true }),
    }),

  saveTemplate: (name: string, date: string) =>
    req<{ template: unknown }>("/api/templates", {
      method: "POST",
      body: JSON.stringify({ name, date }),
    }),

  applyTemplate: (id: number, date: string) =>
    req<{ added: number }>(`/api/templates/${id}/apply`, {
      method: "POST",
      body: JSON.stringify({ date }),
    }),

  deleteTemplate: (id: number) =>
    req<{ ok: true }>(`/api/templates/${id}`, { method: "DELETE" }),

  // Productos · leer etiqueta (F-IA-11, F07 Fase 2)
  readLabel: (files: { base64: string; mediaType: string }[]) =>
    req<LabelReadResult>("/api/ai/label-read", {
      method: "POST",
      body: JSON.stringify({ files }),
    }),

  // Plan · importar dieta (F-IA-9)
  importDiet: (files: { base64: string; mediaType: string }[]) =>
    req<DietImportResult>("/api/ai/diet-import", {
      method: "POST",
      body: JSON.stringify({ files }),
    }),

  createDietVersion: (payload: {
    effectiveFrom: string;
    kcal: number;
    prot: number;
    carb: number | null;
    fat: number | null;
    options: {
      meal: MealKey;
      grp: string;
      name: string;
      baseG: number | null;
      unit: "g" | "ml" | "ud";
      kcal: number;
      prot: number;
      carb: number;
      fat: number;
      variants?: PlanVariant[];
    }[];
  }) =>
    req<{ version: unknown }>("/api/plan/version", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Entreno · importar semana (F-IA-10)
  importTraining: (payload: {
    files?: { base64: string; mediaType: string }[];
    texto?: string;
  }) =>
    req<TrainingImportResult>("/api/ai/training-import", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  createTrainingPlan: (payload: {
    requestId: string;
    programa: string;
    etiqueta: string;
    source: "pdf" | "foto" | "texto";
    weekStart?: string;
    sessions: {
      key: string;
      nombre: string;
      tipo: TrainingTipo;
      contenido: string;
      kcalMin: number | null;
      kcalMax: number | null;
      duracionMin: number | null;
    }[];
    assignments: {
      sessionIndex: number;
      date: string;
      franja: SessionFranja;
    }[];
  }) =>
    req<{ ok: true; assigned: number; skipped: number }>("/api/training/plan", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  updateTrainingSession: (
    id: number,
    patch: {
      nombre?: string;
      tipo?: TrainingTipo;
      contenido?: string;
      kcalMin?: number | null;
      kcalMax?: number | null;
      duracionMin?: number | null;
      franja?: SessionFranja | null;
    },
  ) =>
    req<{ ok: true }>(`/api/training/sessions/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  reassignTrainingSession: (
    id: number,
    date: string | null,
    franja?: SessionFranja | null,
  ) =>
    req<{ ok: true }>(`/api/training/sessions/${id}/assign`, {
      method: "POST",
      body: JSON.stringify({ date, franja }),
    }),

  deleteTrainingSession: (id: number) =>
    req<{ ok: true }>(`/api/training/sessions/${id}`, { method: "DELETE" }),

  saveCanonicalTrainingSession: (date: string, session: CanonicalSessionFields) =>
    req<{
      kind: "created" | "updated";
      session: CanonicalSessionState;
      replacedName: string | null;
      undo: CanonicalTrainingUndo;
    }>("/api/training/session", {
      method: "POST",
      body: JSON.stringify({ date, session }),
    }),

  undoCanonicalTrainingSession: (undo: CanonicalTrainingUndo) =>
    req<{ ok: true }>("/api/training/session", {
      method: "PUT",
      body: JSON.stringify(undo),
    }),

  /*
    F26 Fase 2 · sesión adaptada del día. Tres orígenes (botón de la ficha, Chat,
    edición a mano) y un solo destino: `days.adapted_*`. Guardar con `session`
    vacía la quita. `undo` deshace el pisotón del toast (AC10).
  */
  saveAdaptedSession: (input: { date: string; session: string; reason: string }) =>
    req<{ kind: "saved" | "cleared"; undo: AdaptedSessionUndo }>(
      "/api/day/adapted-session",
      { method: "POST", body: JSON.stringify(input) },
    ),

  undoAdaptedSession: (undo: AdaptedSessionUndo) =>
    req<{ ok: true }>("/api/day/adapted-session", {
      method: "PUT",
      body: JSON.stringify(undo),
    }),

  /** Genera la adaptada (no guarda: la UI la abre para revisar). */
  adaptSession: (input: { date: string; motivo: string }) =>
    req<{ contenido: string }>("/api/ai/adapt-session", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  deleteTrainingPlan: (id: number) =>
    req<{ ok: true }>(`/api/training/plan/${id}`, { method: "DELETE" }),

  // Plan
  patchTargets: (t: {
    kcal: number;
    prot: number;
    carb: number | null;
    fat: number | null;
  }) =>
    req<{ version: unknown }>("/api/plan/targets", {
      method: "PATCH",
      body: JSON.stringify(t),
    }),

  addOption: (opt: PlanOptionInput) =>
    req<{ option: PlanOptionDTO }>("/api/plan/options", {
      method: "POST",
      body: JSON.stringify(opt),
    }),

  updateOption: (id: number, patch: Partial<PlanOptionInput>) =>
    req<{ option: PlanOptionDTO }>(`/api/plan/options/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteOption: (id: number) =>
    req<{ ok: true }>(`/api/plan/options/${id}`, { method: "DELETE" }),

  // Marcas / registros de rendimiento (F03)
  createMark: (mark: {
    name: string;
    measureType: MeasureType;
    unit: string;
    family?: string | null;
  }) =>
    req<{ id: number }>("/api/marks", {
      method: "POST",
      body: JSON.stringify(mark),
    }),

  updateMark: (
    id: number,
    patch: {
      name?: string;
      family?: string | null;
      unit?: string;
      toPace?: true;
    },
  ) =>
    req<{ ok: true }>(`/api/marks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteMark: (id: number) =>
    req<{ ok: true }>(`/api/marks/${id}`, { method: "DELETE" }),

  addMarkEntry: (
    markId: number,
    entry: { value: number; recordedOn: string; note?: string | null },
  ) =>
    req<{ entry: MarkEntryDTO }>(`/api/marks/${markId}/entries`, {
      method: "POST",
      body: JSON.stringify(entry),
    }),

  updateMarkEntry: (
    id: number,
    patch: { value?: number; recordedOn?: string; note?: string | null },
  ) =>
    req<{ ok: true }>(`/api/marks/entries/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteMarkEntry: (id: number) =>
    req<{ ok: true }>(`/api/marks/entries/${id}`, { method: "DELETE" }),

  // MED (F5.1)
  addMed: (m: MedInput) =>
    req<{ med: MedWithDelta }>("/api/med", {
      method: "POST",
      body: JSON.stringify(m),
    }),

  updateMed: (id: number, patch: Partial<MedInput>) =>
    req<{ med: MedWithDelta }>(`/api/med/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  deleteMed: (id: number) =>
    req<{ ok: true }>(`/api/med/${id}`, { method: "DELETE" }),

  listMed: () => req<{ med: MedWithDelta[] }>("/api/med"),

  // Perímetros (F30)
  listPerimeters: () => req<PerimetersData>("/api/perimeters"),

  savePerimeterSession: (input: PerimeterSessionInput) =>
    req<{ ok: true }>("/api/perimeters/sessions", {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  deletePerimeterSession: (key: { date: string; source: MeasureSource }) =>
    req<{ ok: true }>("/api/perimeters/sessions", {
      method: "DELETE",
      body: JSON.stringify(key),
    }),

  createMeasureSite: (name: string) =>
    req<{ site: BodyMeasureSite }>("/api/perimeters/sites", {
      method: "POST",
      body: JSON.stringify({ name }),
    }),

  updateMeasureSite: (id: number, patch: { name?: string; active?: boolean }) =>
    req<{ site: BodyMeasureSite }>(`/api/perimeters/sites/${id}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),

  reorderMeasureSites: (ids: number[]) =>
    req<{ ok: true }>("/api/perimeters/sites/order", {
      method: "PUT",
      body: JSON.stringify({ ids }),
    }),

  // Settings
  saveSessionMap: (map: TrainingByWeekday) =>
    req<{ map: TrainingByWeekday; reviewed: boolean }>("/api/settings/session-map", {
      method: "PATCH",
      body: JSON.stringify({ map }),
    }),

  saveAthleteProfile: (profile: AthleteProfile) =>
    req<{ profile: AthleteProfile }>("/api/settings/athlete-profile", {
      method: "PATCH",
      body: JSON.stringify({ profile }),
    }),

  // F26 Fase 1 · respuesta a la revisión de una lesión vencida (check-in matinal).
  reviewLesion: (input: {
    id: string;
    review: LesionReview;
    capacidad?: string;
  }) =>
    req<{ profile: AthleteProfile }>("/api/settings/lesion-review", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  // F05 Fase 1 · interruptor global de búsqueda web del chat (default ON).
  saveChatWebSearch: (enabled: boolean) =>
    req<{ enabled: boolean }>("/api/settings/chat-web-search", {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),

  // ── IA (Fase 2) — errores del proveedor + status propagados por req() ──
  estimateText: (descripcion: string) =>
    req<EstimateResult>("/api/ai/estimate", {
      method: "POST",
      body: JSON.stringify({ descripcion }),
    }),

  estimatePlanOption: (nombre: string, gramos?: number | null) =>
    req<PlanOptionAiResult>("/api/ai/plan-option", {
      method: "POST",
      body: JSON.stringify({ nombre, gramos: gramos ?? null }),
    }),

  dayDump: (texto: string, date: string) =>
    req<DayDumpResult>("/api/ai/day-dump", {
      method: "POST",
      body: JSON.stringify({ texto, date }),
    }),

  analyzePhoto: (input: {
    imageBase64: string;
    mediaType: string;
    meal: MealKey;
    note?: string | null;
    date: string;
    /** F29: foto del menú del comedor (efímera, solo para el modelo). */
    menu?: { base64: string; mediaType: string };
  }) =>
    req<PhotoResult>("/api/ai/photo", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  analyzeWod: (texto: string, date?: string) =>
    req<WodResult>("/api/ai/wod", {
      method: "POST",
      body: JSON.stringify({ texto, date }),
    }),

  // Entreno · marcar los rótulos de grupo del contenido (F25). Nunca bloquea:
  // si falla, quien llama se queda con el texto original (ver `formatOrKeep`).
  formatTraining: (contenido: string, signal?: AbortSignal) =>
    req<TrainingFormatOutcome>("/api/ai/training-format", {
      method: "POST",
      body: JSON.stringify({ contenido }),
      signal,
    }),

  prepareVisit: () =>
    req<{ text: string }>("/api/ai/prepare-visit", {
      method: "POST",
      body: "{}",
    }),

  coach: (date: string, mode: CoachMode) =>
    req<CoachReading>("/api/ai/coach", {
      method: "POST",
      body: JSON.stringify({ date, mode }),
    }),

  // Chat (F-IA-8) — el envío de mensajes va por streaming (ver components/chat).
  listThreads: () => req<{ threads: ThreadDTO[] }>("/api/chat/threads"),

  // Puente Coach → Chat (F01 Fase 2): siembra un hilo (user + assistant) sin IA.
  seedChatThread: (
    userMessage: string,
    assistantMessage: string,
    handoffId: string,
  ) =>
    req<{ threadId: number }>("/api/chat/threads", {
      method: "POST",
      body: JSON.stringify({ userMessage, assistantMessage, handoffId }),
    }),

  getThread: (id: number) =>
    req<{ id: number; title: string; updatedAt: string; messages: MessageDTO[] }>(
      `/api/chat/threads/${id}`,
    ),

  deleteThread: (id: number) =>
    req<{ ok: true }>(`/api/chat/threads/${id}`, { method: "DELETE" }),

  uploadPhoto: (imageBase64: string, mediaType: string) =>
    req<{ url: string }>("/api/photos", {
      method: "POST",
      body: JSON.stringify({ imageBase64, mediaType }),
    }),

  // ── Salud / datos (Fase 3) ──
  importHealthCsv: (csv: string, apply: boolean) =>
    req<HealthImportResult>("/api/health/import", {
      method: "POST",
      body: JSON.stringify({ csv, apply }),
    }),

  restore: (data: unknown, apply: boolean) =>
    req<RestoreResult>("/api/import", {
      method: "POST",
      body: JSON.stringify({ data, apply }),
    }),
};

export interface HealthImportResult {
  preview: boolean;
  rows: number;
  days: number;
  metrics: number;
  fields: string[];
  hadKj: boolean;
  hadMl: boolean;
  overwriteManual: number;
  imported?: number;
}

export interface RestoreResult {
  preview: boolean;
  incoming?: Record<string, number>;
  current?: Record<string, number>;
  restored?: Record<string, number>;
}
