"use client";
// Lista de control de la migración: cada paso con su estado, una explicación corta, un link para
// resolverlo y, en los pasos manuales, una casilla que se guarda.
import Link from "next/link";
import { useId } from "react";
import { CheckCircle2, Circle, CircleDashed, CircleDot } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  STEP_STATUS_LABEL,
  type MigrationStep,
  type StepStatus,
} from "@/domain/channels/migration-checklist";
import { setMigrationMarkAction } from "@/app/(panel)/canales/migracion/actions";
import { cn } from "@/lib/utils";
import { setSourceOfTruth } from "./channel-actions";
import { ActionNotice } from "./action-notice";
import { useAction } from "./use-action";

const ICON: Record<StepStatus, typeof Circle> = {
  done: CheckCircle2,
  in_progress: CircleDot,
  pending: Circle,
  blocked: CircleDashed,
};

const ICON_CLASS: Record<StepStatus, string> = {
  done: "text-success",
  in_progress: "text-warning",
  pending: "text-foreground",
  blocked: "text-muted-foreground",
};

export type StepLink = { href: string; label: string };

export function MigrationChecklist({
  propertyId,
  steps,
  links,
  editable,
}: {
  propertyId: string;
  steps: MigrationStep[];
  links: Partial<Record<MigrationStep["n"], StepLink>>;
  editable: boolean;
}) {
  return (
    <ol className="space-y-3">
      {steps.map((s) => (
        <StepItem
          key={s.n}
          step={s}
          link={links[s.n]}
          propertyId={propertyId}
          editable={editable}
        />
      ))}
    </ol>
  );
}

function StepItem({
  step,
  link,
  propertyId,
  editable,
}: {
  step: MigrationStep;
  link?: StepLink;
  propertyId: string;
  editable: boolean;
}) {
  const uid = useId();
  const mark = useAction();
  const activate = useAction();
  const Icon = ICON[step.status];
  const markDone = step.manual ? step.status === "done" : false;
  const markDisabled = !editable || mark.pending || step.status === "blocked";

  return (
    <li
      className={cn(
        "rounded-xl border border-border p-4",
        step.status === "done" && "bg-muted/40",
      )}
      data-testid={`migration-step-${step.n}`}
      data-status={step.status}
    >
      <div className="flex items-start gap-3">
        <Icon
          className={cn("mt-0.5 size-5 shrink-0", ICON_CLASS[step.status])}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 className="font-medium">
              <span className="text-muted-foreground">{step.n}.</span>{" "}
              {step.title}
            </h2>
            <span className="text-xs font-medium text-muted-foreground">
              {STEP_STATUS_LABEL[step.status]}
            </span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{step.explain}</p>
          <p className="mt-1 text-sm">{step.detail}</p>

          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {link && step.status !== "done" && (
              <Link
                href={link.href}
                className="text-sm font-medium underline underline-offset-2"
              >
                {link.label}
              </Link>
            )}
            {step.manual && (
              <label
                htmlFor={`${uid}-mark`}
                className={cn(
                  "flex items-center gap-2 text-sm",
                  markDisabled && "opacity-60",
                )}
              >
                <input
                  id={`${uid}-mark`}
                  type="checkbox"
                  className="size-4 accent-[var(--brand)]"
                  checked={markDone}
                  disabled={markDisabled}
                  onChange={(e) =>
                    mark.run(
                      () =>
                        setMigrationMarkAction({
                          propertyId,
                          mark: step.manual!,
                          checked: e.target.checked,
                        }),
                      (v) => (v.checked ? "Marcado." : "Desmarcado."),
                    )
                  }
                  data-testid={`migration-mark-${step.n}`}
                />
                {MARK_TEXT[step.n] ?? "Ya está hecho"}
              </label>
            )}
            {step.n === 7 && step.status !== "done" && editable && (
              <Button
                disabled={step.status === "blocked" || activate.pending}
                onClick={() => {
                  if (
                    !window.confirm(
                      "Desde ahora Channex manda la disponibilidad a todas las OTAs. ¿Activamos?",
                    )
                  )
                    return;
                  activate.run(
                    () => setSourceOfTruth(propertyId, "channex"),
                    "Activado. Desde ahora la disponibilidad sale de acá hacia todos los canales.",
                  );
                }}
                data-testid="migration-activate"
              >
                {activate.pending ? "Activando..." : "Activar Channex"}
              </Button>
            )}
          </div>
          <ActionNotice
            notice={mark.notice ?? activate.notice}
            className="mt-2"
          />
        </div>
      </div>
    </li>
  );
}

const MARK_TEXT: Partial<Record<MigrationStep["n"], string>> = {
  3: "Ya importé todas (o no tenía)",
  4: "Ya lo desconecté",
  6: "Ya lo verifiqué en cada canal",
};
