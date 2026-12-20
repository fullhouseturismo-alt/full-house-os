// Una tarea del tablero: qué, dónde, para cuándo y el botón para cerrarla.
import type { ReactNode } from "react";
import { dueText, isOverdue } from "@/domain/concierge/tasks";
import { cn } from "@/lib/utils";

const ORIGIN: Record<string, string> = {
  guest_app: "Lo pidió el huésped",
  message: "Salió de la charla",
  survey: "Salió de una encuesta",
};

export function TaskRow({
  task: t,
  now,
  extra,
  action,
  testId,
}: {
  task: {
    title: string;
    details: string | null;
    due_at: string | null;
    origin: string | null;
    units: { name: string } | null;
  };
  now: Date;
  extra?: ReactNode;
  action: ReactNode;
  testId: string;
}) {
  const late = isOverdue(t, now);
  return (
    <li
      className={cn(
        "flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3",
        late ? "border-destructive/50 bg-destructive/5" : "border-border",
      )}
      data-testid={testId}
      data-overdue={late}
    >
      <div className="min-w-0 text-sm">
        <p className="text-base font-medium wrap-anywhere">{t.title}</p>
        <p className="text-muted-foreground">
          {t.units?.name ?? "General"}
          {t.origin && ORIGIN[t.origin] ? ` · ${ORIGIN[t.origin]}` : ""}
          {extra}
        </p>
        {t.due_at && (
          <p
            className={
              late ? "font-medium text-destructive" : "text-muted-foreground"
            }
          >
            {dueText(t.due_at, now).replace(/^./, (c) => c.toUpperCase())}
          </p>
        )}
        {t.details && t.details !== t.title && (
          <p className="mt-1 wrap-anywhere whitespace-pre-line">{t.details}</p>
        )}
      </div>
      {action}
    </li>
  );
}
