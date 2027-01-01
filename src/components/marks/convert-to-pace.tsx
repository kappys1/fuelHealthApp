"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  formatMarkValue,
  formatSeconds,
  numbersToPaceSeconds,
  sortEntriesAsc,
} from "@/lib/marks";
import type { MarkDTO } from "@/server/db/queries/marks";

/*
  Convierte en Ritmo una marca creada con otro tipo (#118), conservando registros.
  Enseña cada valor antes → después: es la confirmación de que se ha leído bien.
*/
export function ConvertToPace({
  mark,
  onConvert,
}: {
  mark: MarkDTO;
  onConvert: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const entries = sortEntriesAsc(mark.entries);
  const seconds = numbersToPaceSeconds(entries.map((e) => e.value));

  const convert = async () => {
    setBusy(true);
    try {
      await onConvert();
      toast.success("Marca convertida en ritmo.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo convertir.");
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface-2 p-3">
      <p className="text-[13px] font-medium text-foreground">
        ¿Es un ritmo de carrera?
      </p>
      <ul className="max-h-40 space-y-0.5 overflow-y-auto text-[12px] text-muted-foreground">
        {entries.map((e, i) => (
          <li key={e.id} className="num">
            {formatMarkValue(mark.measureType, e.value, mark.unit)} →{" "}
            <span className="font-semibold text-foreground">
              {formatSeconds(seconds[i] ?? 0)}
            </span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={convert}
        disabled={busy}
        className="min-h-11 w-full rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
      >
        {busy ? "Convirtiendo…" : "Convertir en ritmo"}
      </button>
    </div>
  );
}
