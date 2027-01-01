import { higherIsBetter, type MarkKind } from "@/lib/marks";

/** Dice en voz alta qué cuenta como mejorar (DECISIONS #117). */
export function DirectionHint({ kind }: { kind: MarkKind }) {
  return (
    <span className="mt-1 block text-[11.5px] text-muted-foreground">
      {higherIsBetter(kind) ? "Más es mejor." : "Menos es mejor."}
    </span>
  );
}
