// Piezas de la pantalla Pauta: período, número grande con su comparación y textos de porcentaje.
import Link from "next/link";
import type { ReactNode } from "react";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";
import { cn } from "@/lib/utils";

const number = (decimals: number) =>
  new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
const fixed = [number(0), number(1), number(2)] as const;
export const NONE = "Sin dato";

export const pct = (v: number | null, decimals: 0 | 1 | 2 = 0) =>
  v === null ? NONE : `${fixed[decimals].format(v * 100)}%`;
export const dec = (v: number | null, decimals: 0 | 1 | 2 = 2) =>
  v === null ? NONE : fixed[decimals].format(v);
export const roas = (v: number | null) =>
  v === null ? NONE : `${fixed[1].format(v)}x`;

export function PeriodNav({
  path,
  days,
  options,
}: {
  path: string;
  days: number;
  options: readonly number[];
}) {
  return (
    <nav
      className="flex gap-1 rounded-lg border border-border p-1 text-sm"
      aria-label="Período"
    >
      {options.map((p) => (
        <Link
          key={p}
          href={`${path}?dias=${p}`}
          className={cn(
            "rounded-md px-3 py-1",
            p === days
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:bg-muted",
          )}
          aria-current={p === days ? "page" : undefined}
        >
          {p} días
        </Link>
      ))}
    </nav>
  );
}

/** Cambio contra el período anterior. `good` dice hacia qué lado conviene que se mueva. */
function Change({
  now,
  before,
  text,
  good,
  points,
}: {
  now: number | null;
  before: number | null;
  text: string;
  good: "up" | "down" | null;
  points: boolean;
}) {
  if (before === null) return <>Sin período anterior para comparar</>;
  if (now === null || (before === 0 && !points)) return <>Antes {text}</>;
  const change = Math.round((points ? now - before : now / before - 1) * 100);
  const tone =
    !good || change === 0
      ? ""
      : change > 0 === (good === "up")
        ? "text-success"
        : "text-destructive";
  return (
    <>
      Antes {text}{" "}
      <span className={cn("font-medium whitespace-nowrap", tone)}>
        ({change > 0 ? "+" : ""}
        {change}
        {points ? (Math.abs(change) === 1 ? " punto" : " puntos") : "%"})
      </span>
    </>
  );
}

export function Metric({
  label,
  now,
  before,
  format,
  confidence,
  good = null,
  big = false,
  points = false,
  detail,
  testId,
}: {
  label: string;
  now: number | null;
  before: number | null;
  format: (v: number | null) => string;
  confidence: Confidence;
  good?: "up" | "down" | null;
  big?: boolean;
  /** La métrica ya es un porcentaje: el cambio se cuenta en puntos. */
  points?: boolean;
  detail?: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="rounded-xl border border-border bg-card p-4"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        {now !== null && <ConfidenceBadge level={confidence} />}
      </div>
      <p
        className={cn(
          "mt-2 font-semibold break-words tabular-nums",
          big ? "text-3xl" : "text-xl",
        )}
      >
        {format(now)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        <Change
          now={now}
          before={before}
          text={format(before)}
          good={good}
          points={points}
        />
      </p>
      {detail && <p className="mt-1 text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

export function Notice({
  children,
  testId,
}: {
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className="rounded-lg border border-warning/60 bg-warning/15 px-4 py-3 text-sm"
      data-testid={testId}
    >
      {children}
    </div>
  );
}

/** Etiqueta y valor en una línea, para las tarjetas de campañas y anuncios. */
export function Line({
  label,
  children,
  confidence,
}: {
  label: string;
  children: ReactNode;
  confidence?: Confidence | null;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium tabular-nums">
        {children}
        {confidence && <ConfidenceBadge level={confidence} />}
      </dd>
    </div>
  );
}
