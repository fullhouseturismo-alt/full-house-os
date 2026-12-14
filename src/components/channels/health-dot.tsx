// Semáforo de estado: verde anda, amarillo atención, rojo problema, gris apagado. Siempre con texto.
import { cn } from "@/lib/utils";
import type { HealthLevel } from "@/domain/channels/health-view";

const DOT: Record<HealthLevel, string> = {
  ok: "bg-success",
  warning: "bg-warning",
  error: "bg-destructive",
  off: "bg-muted-foreground/50",
};

const LABEL: Record<HealthLevel, string> = {
  ok: "Bien",
  warning: "Atención",
  error: "Problema",
  off: "Apagado",
};

export function HealthDot({
  level,
  className,
}: {
  level: HealthLevel;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-medium",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn("size-2.5 shrink-0 rounded-full", DOT[level])}
      />
      {LABEL[level]}
    </span>
  );
}
