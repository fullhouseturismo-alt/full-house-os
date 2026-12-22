// Piezas de las pantallas de números: navegación por mes, barras simples con el valor a la vista (no hace
// falta pasar el mouse) y los avisos de quién puede ver esto.
import { ChevronLeft, ChevronRight, CircleDollarSign } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";
import { monthName, shiftMonth } from "@/domain/revenue/panel";
import { formatMoney, type Currency } from "@/lib/money";
import { cn } from "@/lib/utils";

export const REVENUE_TABS = [
  { href: "/revenue", label: "Números" },
  { href: "/revenue/costos", label: "Costos y comisiones" },
  { href: "/revenue/tarifas", label: "Sugerencias de tarifa" },
];
export const REPORT_TABS = [
  { href: "/informes", label: "Informe semanal" },
  { href: "/informes/huespedes", label: "Tipos de huésped" },
];

export const cash = (cents: number | null, currency: Currency) =>
  cents === null
    ? "Sin dato"
    : formatMoney(Math.round(cents), currency, { cents: "never" })
        // Que el signo no quede solo al final de un renglón.
        .replace(" ", "\u00a0");

export const DemoNote = ({ children }: { children?: ReactNode }) => (
  <p className="text-xs text-muted-foreground" data-testid="demo-note">
    Datos de demostración{children ? <>. {children}</> : "."}
  </p>
);

export const NoFinance = ({ title }: { title: string }) => (
  <EmptyState
    className="mt-8"
    icon={<CircleDollarSign />}
    title={title}
    description="Estos números los ven el dueño y el encargado del alojamiento."
  />
);
export const PickProperty = ({ title }: { title: string }) => (
  <EmptyState
    className="mt-8"
    icon={<CircleDollarSign />}
    title={title}
    description="Elegí un alojamiento arriba, en el selector."
  />
);

export function MonthNav({ path, month }: { path: string; month: string }) {
  const arrow =
    "rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground";
  return (
    <nav
      aria-label="Mes"
      className="flex items-center gap-1 rounded-lg border border-border p-1 text-sm"
    >
      <Link
        href={`${path}?mes=${shiftMonth(month, -1)}`}
        aria-label="Mes anterior"
        className={arrow}
      >
        <ChevronLeft className="size-4" />
      </Link>
      <span
        className="min-w-36 text-center font-medium first-letter:uppercase"
        data-testid="mes"
      >
        {monthName(month)}
      </span>
      <Link
        href={`${path}?mes=${shiftMonth(month, 1)}`}
        aria-label="Mes siguiente"
        className={arrow}
      >
        <ChevronRight className="size-4" />
      </Link>
    </nav>
  );
}

export type Bar = {
  key: string;
  label: string;
  value: number;
  text: string;
  detail?: ReactNode;
  confidence?: Confidence;
};

/** Barras horizontales, una por elemento, con el valor escrito al lado. */
export function Bars({ items, testId }: { items: Bar[]; testId?: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-3" data-testid={testId}>
      {items.map((i) => (
        <li key={i.key} data-key={i.key}>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
            <span className="font-medium">{i.label}</span>
            <span className="flex items-center gap-2 tabular-nums">
              {i.text}
              {i.confidence && <ConfidenceBadge level={i.confidence} />}
            </span>
          </div>
          <div className="mt-1 h-2 rounded-r bg-muted" aria-hidden>
            <div
              className="h-2 rounded-r bg-[#257de0]"
              style={{ width: `${Math.max(0, (i.value / max) * 100)}%` }}
            />
          </div>
          {i.detail && (
            <p className="mt-1 text-xs text-muted-foreground">{i.detail}</p>
          )}
        </li>
      ))}
    </ul>
  );
}

export type Column = {
  key: string;
  label: string;
  value: number;
  text: string;
  /** Marca de referencia en la misma escala (por ejemplo, la ocupación de equilibrio). */
  mark?: number | null;
  soft?: boolean;
};

/** Columnas en orden de tiempo. Con muchas, se desplaza de costado sin mover la página. */
export function Columns({
  items,
  max,
  testId,
  label,
}: {
  items: Column[];
  max?: number;
  testId?: string;
  label: string;
}) {
  const top =
    max ?? Math.max(1, ...items.flatMap((i) => [i.value, i.mark ?? 0]));
  return (
    <div
      className="overflow-x-auto"
      tabIndex={0}
      role="group"
      aria-label={label}
    >
      <ol className="flex min-w-max gap-2 sm:min-w-0" data-testid={testId}>
        {items.map((i) => (
          <li
            key={i.key}
            className="w-12 flex-none text-center sm:w-auto sm:flex-1"
            data-key={i.key}
          >
            <p className="text-xs whitespace-nowrap tabular-nums">{i.text}</p>
            <div
              className="relative mx-auto mt-1 flex h-32 w-6 items-end border-b border-border"
              aria-hidden
            >
              <div
                className={cn(
                  "w-full rounded-t",
                  i.soft ? "bg-[#257de0]/45" : "bg-[#257de0]",
                )}
                style={{
                  height: `${Math.min(100, (Math.max(0, i.value) / top) * 100)}%`,
                }}
              />
              {i.mark != null && (
                <div
                  className="absolute -right-1.5 -left-1.5 h-0.5 bg-foreground"
                  style={{ bottom: `${Math.min(100, (i.mark / top) * 100)}%` }}
                />
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{i.label}</p>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Número grande con una frase abajo, para el panel del dueño. */
export function Big({
  label,
  value,
  confidence,
  children,
  testId,
}: {
  label: string;
  value: string;
  confidence: Confidence;
  children: ReactNode;
  testId: string;
}) {
  return (
    <div
      className="rounded-xl border border-border bg-card p-4 sm:p-5"
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm text-muted-foreground">{label}</h2>
        <ConfidenceBadge level={confidence} />
      </div>
      <p className="mt-2 text-3xl font-semibold break-words tabular-nums">
        {value}
      </p>
      <div className="mt-1 text-sm text-muted-foreground">{children}</div>
    </div>
  );
}
