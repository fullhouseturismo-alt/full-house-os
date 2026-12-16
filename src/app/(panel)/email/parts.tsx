// Piezas de Email: un número con su etiqueta de confianza y el permiso que falta.
import type { ReactNode } from "react";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";

export function Stat({
  label,
  value,
  confidence,
  note,
  testId,
}: {
  label: string;
  value: string;
  confidence: Confidence;
  note?: ReactNode;
  testId: string;
}) {
  return (
    <div
      className="rounded-xl border border-border bg-card p-4"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        <ConfidenceBadge level={confidence} />
      </div>
      <p className="mt-2 text-xl font-semibold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export const OnlyManagers = () => (
  <p className="text-sm text-muted-foreground">
    Esto lo puede cambiar solo el dueño o el encargado.
  </p>
);
