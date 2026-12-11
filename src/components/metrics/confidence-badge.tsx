// Etiqueta de confianza que acompaña a cada número (docs/METRICAS.md).
// VERIFICADO: sólido. PROXY: contorno. HIPÓTESIS: contorno punteado.
import { cn } from "@/lib/utils";
import type { Database } from "@/lib/supabase/database.types";

export type Confidence = Database["public"]["Enums"]["confidence"];

const config: Record<
  Confidence,
  { label: string; className: string; title: string }
> = {
  verified: {
    label: "VERIFICADO",
    className: "border-foreground bg-foreground text-background",
    title: "Dato confirmado por la fuente (pago, reserva, plataforma).",
  },
  proxy: {
    label: "PROXY",
    className: "border-foreground/70 text-foreground",
    title: "Dato aproximado a partir de una señal indirecta.",
  },
  hypothesis: {
    label: "HIPÓTESIS",
    className: "border-dashed border-foreground/60 text-muted-foreground",
    title: "Estimación sin confirmar. Tomalo como pista, no como dato.",
  },
};

export function ConfidenceBadge({
  level,
  className,
}: {
  level: Confidence;
  className?: string;
}) {
  const c = config[level];
  return (
    <span
      title={c.title}
      data-confidence={level}
      className={cn(
        "inline-flex h-5 items-center rounded border px-1.5 text-[10px] font-semibold tracking-wider",
        c.className,
        className,
      )}
    >
      {c.label}
    </span>
  );
}
