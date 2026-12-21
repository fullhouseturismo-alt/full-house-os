// Piezas chicas que se repiten en recepción, caja y operaciones.
import Link from "next/link";
import type { ReactNode } from "react";
import { Label } from "@/components/ui/label";
import { UNIT_STATUS, type UnitStatus } from "@/domain/pms/housekeeping";
import { cn } from "@/lib/utils";

export function Section({
  title,
  aside,
  children,
  testId,
  className,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-xl border border-border bg-card p-4 sm:p-5",
        className,
      )}
      data-testid={testId}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-heading text-lg font-semibold">{title}</h2>
        {aside}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Fold({
  title,
  children,
  testId,
  open,
}: {
  title: string;
  children: ReactNode;
  testId?: string;
  open?: boolean;
}) {
  return (
    <details
      className="rounded-lg border border-border"
      data-testid={testId}
      open={open}
    >
      <summary className="cursor-pointer px-3 py-2.5 text-sm font-medium">
        {title}
      </summary>
      <div className="border-t border-border p-3">{children}</div>
    </details>
  );
}

const STATUS_STYLE: Record<UnitStatus, string> = {
  dirty: "border-warning/60 bg-warning/20",
  clean: "border-success/50 bg-success/15",
  inspected: "border-success/50 bg-success/15",
  out_of_service: "border-destructive/40 bg-destructive/10",
};

export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs whitespace-nowrap",
        STATUS_STYLE[status],
      )}
      data-testid="unit-status"
    >
      {UNIT_STATUS[status]}
    </span>
  );
}

export function Tabs({
  items,
  current,
}: {
  items: { href: string; label: string }[];
  current: string;
}) {
  return (
    <nav
      aria-label="Secciones"
      className="mt-5 flex gap-1 overflow-x-auto border-b border-border"
    >
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.href === current ? "page" : undefined}
          className={cn(
            "border-b-2 px-3 py-2 text-sm whitespace-nowrap",
            i.href === current
              ? "border-primary font-medium"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}

export const DESK_TABS = [
  { href: "/recepcion", label: "Hoy" },
  { href: "/recepcion/ficha", label: "Ficha de pasajeros" },
  { href: "/recepcion/configuracion", label: "Configuración" },
];
export const CASH_TABS = [
  { href: "/caja", label: "Caja" },
  { href: "/caja/facturas", label: "Facturas" },
  { href: "/caja/cierres", label: "Cierres diarios" },
];
