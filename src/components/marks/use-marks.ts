"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/client-api";
import {
  DEFAULT_PACE_UNIT,
  type MeasureType,
  numbersToPaceSeconds,
  paceDistance,
} from "@/lib/marks";
import type { MarkDTO, MarkEntryDTO } from "@/server/db/queries/marks";

// Espejo optimista de convertMarkToPace (servidor): misma función pura.
function asPace(m: MarkDTO): MarkDTO {
  const seconds = numbersToPaceSeconds(m.entries.map((e) => e.value));
  return {
    ...m,
    measureType: "time",
    unit: paceDistance(m.unit) ? m.unit : DEFAULT_PACE_UNIT,
    entries: m.entries.map((e, i) => ({ ...e, value: seconds[i] ?? e.value })),
  };
}

/*
  Estado optimista de marcas (F03), compartido por el bloque de Plan·Entrenos y el
  carril del Historial. La BD es la fuente de verdad, pero mutamos local para
  respuesta instantánea (07 §2): editar = optimista; borrar entrada = optimista con
  undo; borrar marca = confirmación (en el sheet) + optimista con revert si falla.

  Plan y Progreso son rutas distintas con estados useMarks INDEPENDIENTES. Cada
  mutación confirmada llama a router.refresh() para invalidar el Router Cache (mismo
  patrón que plan-client con las opciones de dieta, DECISIONS #69): sin él, crear una
  marca en Plan no aparecía en Progreso·Historial (RSC cacheado) hasta recargar la
  app, y borrarla en Historial la dejaba viva en Plan. La pantalla actual ya está al
  día por el estado optimista; el refresh sincroniza la OTRA ruta al navegar.
*/
type Entry = { value: number; recordedOn: string; note: string | null };

const byName = (a: MarkDTO, b: MarkDTO) =>
  a.name.localeCompare(b.name, "es") || a.id - b.id;

export function useMarks(initialMarks: MarkDTO[]) {
  const router = useRouter();
  const [marks, setMarks] = useState<MarkDTO[]>(initialMarks);

  const createMark = async (
    mark: {
      name: string;
      measureType: MeasureType;
      unit: string;
      family?: string | null;
    },
    entry: Entry,
  ) => {
    const { id } = await api.createMark(mark);
    const { entry: created } = await api.addMarkEntry(id, entry);
    setMarks((prev) =>
      [
        ...prev,
        { id, ...mark, family: mark.family ?? null, entries: [created] },
      ].sort(byName),
    );
    router.refresh();
  };

  // Editar la marca (F11): nombre, familia y/o unidad. Optimista con revert, calcado de
  // updateEntry. Un cambio de nombre reordena la lista (byName) → re-sort tras mutar.
  const updateMark = async (
    markId: number,
    patch: {
      name?: string;
      family?: string | null;
      unit?: string;
      toPace?: true;
    },
  ) => {
    const snapshot = marks;
    const { toPace, ...fields } = patch;
    const apply = (m: MarkDTO) => {
      const next = { ...m, ...fields };
      return toPace ? asPace(next) : next;
    };
    setMarks((prev) =>
      prev.map((m) => (m.id === markId ? apply(m) : m)).sort(byName),
    );
    try {
      await api.updateMark(markId, patch);
      router.refresh();
    } catch (err) {
      setMarks(snapshot); // revert
      throw err;
    }
  };

  const addEntry = async (markId: number, entry: Entry) => {
    const { entry: created } = await api.addMarkEntry(markId, entry);
    setMarks((prev) =>
      prev.map((m) =>
        m.id === markId ? { ...m, entries: [...m.entries, created] } : m,
      ),
    );
    router.refresh();
  };

  const updateEntry = async (markId: number, entryId: number, patch: Entry) => {
    const snapshot = marks;
    // Optimista: aplica el cambio ya.
    setMarks((prev) =>
      prev.map((m) =>
        m.id === markId
          ? {
              ...m,
              entries: m.entries.map((e) =>
                e.id === entryId ? { ...e, ...patch } : e,
              ),
            }
          : m,
      ),
    );
    try {
      await api.updateMarkEntry(entryId, patch);
      router.refresh();
    } catch (err) {
      setMarks(snapshot); // revert
      throw err;
    }
  };

  // Re-inserta una entrada borrada (undo). Optimista con feedback: reaparece al
  // instante con su id antiguo y, cuando la API confirma, se sustituye por la fila
  // real (id nuevo); si la API falla, se quita y se avisa (con red inestable el
  // undo no puede quedarse en silencio — bug real reportado 2026-07-14).
  const restoreEntry = (markId: number, entry: MarkEntryDTO) => {
    setMarks((prev) =>
      prev.map((m) =>
        m.id === markId ? { ...m, entries: [...m.entries, entry] } : m,
      ),
    );
    api
      .addMarkEntry(markId, {
        value: entry.value,
        recordedOn: entry.recordedOn,
        note: entry.note,
      })
      .then(({ entry: created }) => {
        setMarks((prev) =>
          prev.map((m) =>
            m.id === markId
              ? {
                  ...m,
                  entries: m.entries.map((e) =>
                    e.id === entry.id ? created : e,
                  ),
                }
              : m,
          ),
        );
        router.refresh();
      })
      .catch((err) => {
        setMarks((prev) =>
          prev.map((m) =>
            m.id === markId
              ? { ...m, entries: m.entries.filter((e) => e.id !== entry.id) }
              : m,
          ),
        );
        toast.error(err instanceof Error ? err.message : "No se pudo deshacer.");
      });
  };

  // Sin toast de undo: el borrado ocurre DENTRO del sheet (Radix Dialog modal), y un
  // toast de Sonner se renderiza fuera → react-remove-scroll lo deja sin clics. El
  // «Deshacer» vive inline en el sheet y llama a restoreEntry (bug real 2026-07-14).
  const deleteEntry = (markId: number, entry: MarkEntryDTO) => {
    const snapshot = marks;
    setMarks((prev) =>
      prev.map((m) =>
        m.id === markId
          ? { ...m, entries: m.entries.filter((e) => e.id !== entry.id) }
          : m,
      ),
    );
    api
      .deleteMarkEntry(entry.id)
      .then(() => router.refresh())
      .catch((err) => {
        setMarks(snapshot);
        toast.error(err instanceof Error ? err.message : "No se pudo borrar.");
      });
  };

  const deleteMark = async (markId: number) => {
    const snapshot = marks;
    setMarks((prev) => prev.filter((m) => m.id !== markId));
    try {
      await api.deleteMark(markId);
      router.refresh();
    } catch (err) {
      setMarks(snapshot); // revert
      throw err;
    }
  };

  return {
    marks,
    createMark,
    updateMark,
    addEntry,
    updateEntry,
    deleteEntry,
    restoreEntry,
    deleteMark,
  };
}
