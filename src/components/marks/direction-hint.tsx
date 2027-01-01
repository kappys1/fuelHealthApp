import { higherIsBetter, type MarkKind } from "@/lib/marks";

/** Dice en voz alta qué cuenta como mejorar: la unidad lo decide (DECISIONS #117). */
export function DirectionHint({ kind }: { kind: MarkKind }) {
  return (
    <span className="mt-1 block text-[11.5px] text-muted-foreground">
      {higherIsBetter(kind)
        ? "Más es mejor. Si es un ritmo, usa min/km."
        : "Menos es mejor."}
    </span>
  );
}
