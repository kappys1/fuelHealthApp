import { ensureAuth, serverError } from "@/lib/api";
import { dayKey, shiftDayKey } from "@/lib/dates";
import { retry } from "@/lib/retry";
import { computeCanonicalDeficit } from "@/server/analytics/deficit";
import { computeFlexibleImpact } from "@/server/analytics/flexibleImpact";
import { computeTrajectory } from "@/server/analytics/trajectory";
import { getAthleteContexts } from "@/server/ai/athlete";
import { runText } from "@/server/ai/client";
import {
  dayLines,
  flexibleImpactLine,
  marksContext,
  medLines,
  trajectoryLine,
  trendSummary,
  visitPerimeterLine,
} from "@/server/ai/context";
import { aiErrorResponse } from "@/server/ai/errors";
import { prepareVisitPrompt } from "@/server/ai/prompts";
import { listMarksWithEntries } from "@/server/db/queries/marks";
import { listMed } from "@/server/db/queries/med";
import { listPerimeters } from "@/server/db/queries/perimeters";
import { getTrendData } from "@/server/db/queries/trend";

/*
  F-IA-7 · Preparar visita al nutricionista. Contexto: últimos 30 días naturales +
  historial MED completo + tendencia calculada. Respuesta en texto plano (máx 200
  palabras). Límite ético (principio 8): observaciones y preguntas, nunca pautas.
*/
export async function POST() {
  const unauth = await ensureAuth();
  if (unauth) return unauth;

  const today = dayKey();
  let trend: Awaited<ReturnType<typeof getTrendData>>;
  let meds: Awaited<ReturnType<typeof listMed>>;
  let marks: Awaited<ReturnType<typeof listMarksWithEntries>>;
  let perimeters: Awaited<ReturnType<typeof listPerimeters>>;
  try {
    [trend, meds, marks, perimeters] = await Promise.all([
      retry(() => getTrendData()),
      retry(() => listMed()),
      retry(() => listMarksWithEntries()),
      retry(() => listPerimeters()),
    ]);
  } catch (err) {
    return serverError(err);
  }

  const { records, currentTarget } = trend;
  // F22 · AC2: misma ventana canónica (30 d) que la pantalla, Chat y Coach.
  const deficit = computeCanonicalDeficit(records, today);
  const trajectory = computeTrajectory(records, today);
  const flexibleImpact = computeFlexibleImpact(records, today);
  const lastWeight =
    [...records].reverse().find((r) => r.weight != null)?.weight ?? null;
  const visitFrom = shiftDayKey(today, -29);
  const visitRecords = records.filter(
    (record) => record.date >= visitFrom && record.date <= today,
  );

  // ATHLETE_CONTEXT dinámico (doc 10 A2) + mapeo para el calendario del día en curso.
  let atleta: Awaited<ReturnType<typeof getAthleteContexts>>;
  try {
    atleta = await retry(() => getAthleteContexts(today, lastWeight));
  } catch (err) {
    return serverError(err);
  }

  try {
    const text = await runText({
      kind: "coach",
      task: "coach",
      prompt: prepareVisitPrompt({
        atleta: atleta.full,
        today,
        kcal: currentTarget.kcal > 0 ? currentTarget.kcal : null,
        prot: currentTarget.prot > 0 ? currentTarget.prot : null,
        meds: medLines(meds),
        tendencia: [
          trendSummary(deficit),
          trajectoryLine(trajectory),
          flexibleImpactLine(flexibleImpact),
          // F30 Fase 2: perímetros desde la visita anterior (última MED), por fuente.
          visitPerimeterLine(perimeters, meds.at(-1)?.date ?? null),
        ]
          .filter(Boolean)
          .join("\n"),
        filas: dayLines(visitRecords, 30, {
          trainingByWeekday: atleta.trainingByWeekday,
          today,
        }),
        marks: marksContext(marks),
      }),
      // Presupuesto amplio: thinking "medium" (análisis) + 200 palabras de texto
      // deben caber sin truncar. Los tokens de thinking cuentan aquí (DECISIONS #48).
      maxOutputTokens: 4096,
    });
    return Response.json({ text });
  } catch (err) {
    return aiErrorResponse(err);
  }
}
