"use client";

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { PerimeterChart, SOURCE_COLOR } from "@/components/charts/perimeter-chart";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Stepper } from "@/components/ui/stepper";
import { api } from "@/lib/client-api";
import { dayKey, labelForKey } from "@/lib/dates";
import {
  formSites,
  groupSessions,
  lastSource,
  MEASURE_SOURCES,
  prefillValues,
  siteSummaries,
  type BodyMeasureSite,
  type MeasureSession,
  type MeasureSource,
  type MeasurementWithDelta,
} from "@/server/analytics/perimeters";
import type { PerimetersData } from "@/server/db/queries/perimeters";
import { HowCalculated } from "./how-calculated";

/*
  Bloque «Perímetros» de Progreso → MED (F30). Cada fuente se compara SOLO consigo
  misma (principio 5). Las diferencias van en color NEUTRO: la app no juzga el signo
  (que la cintura suba es mala señal en déficit y esperable en volumen).
*/

const SOURCE_LABEL: Record<MeasureSource, string> = {
  propia: "Propia",
  nutricionista: "Nutricionista",
};

const cm = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const signedCm = (n: number) =>
  `${n.toLocaleString("es-ES", { maximumFractionDigits: 1, signDisplay: "exceptZero" })} cm`;
const parseCm = (s: string): number | null =>
  s.trim() === "" ? null : Number(s.replace(",", "."));
const shortDate = (d: string) => labelForKey(d).replace(/^\S+\s/, "");

type FormTarget = { mode: "new" } | { mode: "edit"; session: MeasureSession };

export function Perimeters({ initial }: { initial: PerimetersData }) {
  const [data, setData] = useState(initial);
  const [target, setTarget] = useState<FormTarget | null>(null);

  const summaries = useMemo(
    () => siteSummaries(data.sites, data.measurements),
    [data],
  );
  const sessions = useMemo(() => groupSessions(data.measurements), [data.measurements]);
  const siteName = useMemo(
    () => new Map(data.sites.map((s) => [s.id, s.name] as const)),
    [data.sites],
  );

  const refresh = async () => {
    try {
      setData(await api.listPerimeters());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo recargar.");
    }
  };

  return (
    <section className="wellness-card overflow-hidden">
      <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div>
          <h2 className="text-[14px] font-semibold text-foreground">Perímetros</h2>
          <p className="text-[11px] text-muted-foreground">
            Cada fuente se compara solo consigo misma
          </p>
        </div>
        <div className="flex items-center gap-1">
          <HowCalculated
            title="Perímetros"
            what="Centímetros de cada punto de medida, por fuente: los que te mides tú y los que mide tu nutricionista."
            formula="La diferencia es siempre actual − anterior del mismo punto y la misma fuente. Nunca se resta una medida tuya a una del nutricionista."
            action="La app no juzga si subir o bajar es bueno: depende de si estás en déficit o en volumen. Mira la dirección a lo largo de varias tomas."
          />
          <button
            type="button"
            onClick={() => setTarget({ mode: "new" })}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-3 text-[13px] font-semibold text-primary"
          >
            <Plus className="size-4 text-primary" aria-hidden />
            Añadir
          </button>
        </div>
      </div>

      <ul className="divide-y divide-line">
        {summaries.map((s) => (
          <li key={s.siteId} className="px-5 py-4">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[13px] font-semibold text-foreground">
                {s.name}
                {!s.active ? (
                  <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                    (desactivada)
                  </span>
                ) : null}
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
              {MEASURE_SOURCES.map((src) => {
                const last = s.latest[src];
                return last ? <LatestValue key={src} source={src} row={last} /> : null;
              })}
              {!s.latest.propia && !s.latest.nutricionista ? (
                <span className="text-[12px] text-muted-foreground">Sin medidas aún</span>
              ) : null}
            </div>
            <div className="mt-2">
              <PerimeterChart series={s.series} />
            </div>
          </li>
        ))}
      </ul>

      {sessions.length > 0 ? (
        <div className="border-t border-line">
          <p className="px-5 pt-4 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Mediciones
          </p>
          <ul className="divide-y divide-line">
            {sessions.map((sess) => (
              <li key={`${sess.date}-${sess.source}`}>
                <button
                  type="button"
                  onClick={() => setTarget({ mode: "edit", session: sess })}
                  className="flex min-h-14 w-full items-center gap-3 px-5 py-3 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-foreground">
                      {labelForKey(sess.date)} · {SOURCE_LABEL[sess.source]}
                    </span>
                    <span className="num mt-0.5 block text-[11px] text-muted-foreground">
                      {Object.entries(sess.values)
                        .map(([id, v]) => `${siteName.get(Number(id)) ?? "?"} ${cm(v)}`)
                        .join(" · ")}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {target ? (
        <PerimeterForm
          key={target.mode === "edit" ? `${target.session.date}-${target.session.source}` : "new"}
          target={target}
          data={data}
          onSitesChanged={refresh}
          onClose={() => setTarget(null)}
          onSaved={async () => {
            setTarget(null);
            await refresh();
          }}
        />
      ) : null}
    </section>
  );
}

function LatestValue({ source, row }: { source: MeasureSource; row: MeasurementWithDelta }) {
  return (
    <span className="text-[12px]">
      <span
        className="mr-1.5 inline-block size-2 rounded-full align-middle"
        style={{ background: SOURCE_COLOR[source] }}
        aria-hidden
      />
      <span className="text-muted-foreground">{SOURCE_LABEL[source]} </span>
      <span className="num font-semibold text-foreground">{cm(row.valueCm)} cm</span>
      {/* Neutro a propósito (AC 6): la diferencia no se colorea según el signo. */}
      <span className="num ml-1.5 text-muted-foreground">
        {row.deltaCm != null && row.prevDate
          ? `${signedCm(row.deltaCm)} desde ${shortDate(row.prevDate)}`
          : `· ${shortDate(row.date)}`}
      </span>
    </span>
  );
}

// ── Sheet de alta / edición (+ «Editar medidas») ──
function PerimeterForm({
  target,
  data,
  onSitesChanged,
  onClose,
  onSaved,
}: {
  target: FormTarget;
  data: PerimetersData;
  onSitesChanged: () => Promise<void>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const editing = target.mode === "edit" ? target.session : null;
  const toText = (vals: Record<number, number | null>) =>
    Object.fromEntries(
      Object.entries(vals).map(([k, v]) => [k, v == null ? "" : String(v)]),
    ) as Record<number, string>;

  const [view, setView] = useState<"form" | "sites">("form");
  const [date, setDate] = useState(editing?.date ?? dayKey());
  const [source, setSource] = useState<MeasureSource>(
    editing?.source ?? lastSource(data.measurements),
  );
  const [values, setValues] = useState<Record<number, string>>(() =>
    editing
      ? toText(editing.values)
      : toText(prefillValues(data.sites, data.measurements, lastSource(data.measurements))),
  );
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const sites = formSites(data.sites);

  const pickSource = (next: MeasureSource) => {
    setSource(next);
    // Alta: precarga el último valor de ESA fuente (cada fuente consigo misma).
    if (!editing) setValues(toText(prefillValues(data.sites, data.measurements, next)));
  };

  const submit = async () => {
    const payload = sites.map((s) => ({ siteId: s.id, valueCm: parseCm(values[s.id] ?? "") }));
    if (payload.some((p) => p.valueCm != null && !(p.valueCm >= 1 && p.valueCm <= 300))) {
      toast.error("Revisa los valores: entre 1 y 300 cm.");
      return;
    }
    if (!editing && payload.every((p) => p.valueCm == null)) {
      toast.error("Añade al menos un perímetro.");
      return;
    }
    setBusy(true);
    try {
      await api.savePerimeterSession({
        date,
        source,
        values: payload,
        original: editing ? { date: editing.date, source: editing.source } : undefined,
      });
      toast.success(editing ? "Medición actualizada." : "Medición añadida.");
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await api.deletePerimeterSession({ date: editing.date, source: editing.source });
      toast.success("Medición borrada.");
      setConfirmDelete(false);
      await onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo borrar.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open onOpenChange={(v) => !v && !busy && onClose()}>
      <SheetContent side="bottom" className="max-h-[92dvh] gap-0 overflow-y-auto">
        {view === "sites" ? (
          <>
            <SheetHeader className="pb-2">
              <SheetTitle>Editar medidas</SheetTitle>
            </SheetHeader>
            <SitesEditor
              sites={data.sites}
              onChanged={onSitesChanged}
              onBack={() => setView("form")}
            />
          </>
        ) : (
          <>
            <SheetHeader className="pb-2">
              <SheetTitle>{editing ? "Editar perímetros" : "Nuevos perímetros"}</SheetTitle>
            </SheetHeader>
            <div className="space-y-4 px-4 pb-8">
              <label className="block">
                <span className="mb-1 block text-[12px] text-muted-foreground">Fecha</span>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="num h-11 w-full rounded-lg border border-input bg-surface px-2.5 text-base outline-none focus-visible:border-ring"
                  aria-label="Fecha de la medición"
                />
              </label>
              <div role="radiogroup" aria-label="Fuente" className="grid grid-cols-2 gap-2">
                {MEASURE_SOURCES.map((src) => (
                  <button
                    key={src}
                    type="button"
                    role="radio"
                    aria-checked={source === src}
                    onClick={() => pickSource(src)}
                    className={`min-h-11 rounded-xl border px-3 text-[13px] font-semibold ${
                      source === src
                        ? "border-primary bg-primary-soft text-primary"
                        : "border-line bg-surface-2 text-muted-foreground"
                    }`}
                  >
                    {SOURCE_LABEL[src]}
                  </button>
                ))}
              </div>
              <div className="space-y-3">
                {sites.map((s) => (
                  <label key={s.id} className="block">
                    <span className="mb-1 block text-[11px] text-muted-foreground">
                      {s.name} (cm)
                    </span>
                    <Stepper
                      value={values[s.id] ?? ""}
                      onChange={(v) => setValues((vs) => ({ ...vs, [s.id]: v }))}
                      step={0.5}
                      suffix="cm"
                      ariaLabel={`${s.name} cm`}
                      className="w-full"
                    />
                  </label>
                ))}
                {sites.length === 0 ? (
                  <p className="text-[12px] text-muted-foreground">
                    No hay medidas activas. Actívalas o añade una en «Editar medidas».
                  </p>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => setView("sites")}
                className="min-h-11 text-[13px] font-semibold text-primary underline-offset-2 hover:underline"
              >
                Editar medidas
              </button>
              <p className="text-[12px] leading-relaxed text-muted-foreground">
                Protocolo: por la mañana, en ayunas y después de pesarte, cada dos
                semanas. Siempre en el mismo punto; haz dos tomas y apunta la media.
                Lo que no midas, déjalo en blanco.
              </p>
              <div className="flex items-center justify-between gap-2 pt-1">
                {editing ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-destructive"
                  >
                    <Trash2 className="size-4" aria-hidden /> Borrar
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-11 rounded-xl px-4 text-sm font-medium text-muted-foreground"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={submit}
                    disabled={busy}
                    className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                  >
                    {editing ? "Guardar" : "Añadir"}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
        <ConfirmDialog
          open={confirmDelete}
          onOpenChange={(open) => !open && !busy && setConfirmDelete(false)}
          title="Borrar medición"
          description={
            editing
              ? `Se borrarán los perímetros del ${labelForKey(editing.date)} (${SOURCE_LABEL[editing.source].toLowerCase()}). Las diferencias posteriores se recalcularán.`
              : ""
          }
          confirmLabel="Borrar medición"
          busy={busy}
          onConfirm={remove}
        />
      </SheetContent>
    </Sheet>
  );
}

// ── Gestión de puntos: renombrar, reordenar, desactivar, añadir. Nunca borrar. ──
function SitesEditor({
  sites,
  onChanged,
  onBack,
}: {
  sites: BodyMeasureSite[];
  onChanged: () => Promise<void>;
  onBack: () => void;
}) {
  const ordered = [...sites].sort((a, b) => a.sort - b.sort || a.id - b.id);
  const [names, setNames] = useState<Record<number, string>>(() =>
    Object.fromEntries(sites.map((s) => [s.id, s.name])),
  );
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  };

  const rename = (s: BodyMeasureSite) => {
    const name = (names[s.id] ?? "").trim();
    if (!name || name === s.name) {
      setNames((ns) => ({ ...ns, [s.id]: s.name }));
      return;
    }
    void run(() => api.updateMeasureSite(s.id, { name }));
  };

  const move = (index: number, dir: -1 | 1) => {
    const ids = ordered.map((s) => s.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j]!, ids[index]!];
    void run(() => api.reorderMeasureSites(ids));
  };

  const add = () => {
    const name = newName.trim();
    if (!name) return;
    void run(async () => {
      const { site } = await api.createMeasureSite(name);
      setNames((ns) => ({ ...ns, [site.id]: site.name }));
      setNewName("");
    });
  };

  return (
    <div className="space-y-4 px-4 pb-8">
      <ul className="space-y-2">
        {ordered.map((s, i) => (
          <li key={s.id} className="flex items-center gap-1.5">
            <input
              value={names[s.id] ?? s.name}
              onChange={(e) => setNames((ns) => ({ ...ns, [s.id]: e.target.value }))}
              onBlur={() => rename(s)}
              aria-label={`Nombre de ${s.name}`}
              className={`h-11 min-w-0 flex-1 rounded-lg border border-input bg-surface px-2.5 text-base outline-none focus-visible:border-ring ${
                s.active ? "text-foreground" : "text-muted-foreground"
              }`}
            />
            <button
              type="button"
              onClick={() => move(i, -1)}
              disabled={busy || i === 0}
              aria-label={`Subir ${s.name}`}
              className="app-icon-button disabled:opacity-40"
            >
              <ArrowUp className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => move(i, 1)}
              disabled={busy || i === ordered.length - 1}
              aria-label={`Bajar ${s.name}`}
              className="app-icon-button disabled:opacity-40"
            >
              <ArrowDown className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => void run(() => api.updateMeasureSite(s.id, { active: !s.active }))}
              disabled={busy}
              className="min-h-11 w-24 shrink-0 rounded-xl border border-line bg-surface-2 px-2 text-[12px] font-semibold text-foreground disabled:opacity-60"
            >
              {s.active ? "Desactivar" : "Activar"}
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
          placeholder="Nueva medida (p. ej. Cadera)"
          aria-label="Nueva medida"
          maxLength={60}
          className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-surface px-2.5 text-base outline-none focus-visible:border-ring"
        />
        <button
          type="button"
          onClick={add}
          disabled={busy || newName.trim() === ""}
          className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          Añadir
        </button>
      </div>
      <p className="text-[12px] leading-relaxed text-muted-foreground">
        Desactivar oculta la medida del formulario; su historial se conserva.
      </p>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-11 items-center gap-1 text-[13px] font-semibold text-primary"
      >
        <ChevronLeft className="size-4" aria-hidden /> Volver a la medición
      </button>
    </div>
  );
}
