// Puesta en marcha: qué falta cargar en el alojamiento elegido, en orden, con un botón para cada cosa.
import type { Metadata } from "next";
import { CheckCircle2, Circle } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import { nextStep, setupGroups } from "@/domain/setup/steps";
import { appUrl } from "@/integrations/mercadopago/checkout";
import { getPanelContext } from "@/lib/auth";
import { canSeeFinance } from "@/lib/finance";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { CopyField } from "../../motor-reservas/client";
import { saveDomainsAction, saveProfileAction } from "../actions";
import { setupFacts } from "../data";
import { TYPE_LABELS } from "../types";

export const metadata: Metadata = { title: "Puesta en marcha" };

const SELECT =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm";

export default async function PuestaEnMarchaPage({
  searchParams,
}: PageProps<"/alojamientos/puesta-en-marcha">) {
  const ctx = await getPanelContext();
  const { creado } = await searchParams;
  const p = ctx.current;
  if (!p)
    return (
      <EmptyState
        title="Puesta en marcha"
        description="Creá un alojamiento para empezar."
        action={
          <ButtonLink href="/alojamientos/nuevo">Nuevo alojamiento</ButtonLink>
        }
      />
    );
  if (!canManage(ctx, p.orgId, p.id))
    return (
      <EmptyState
        title="Puesta en marcha"
        description="Esto lo cargan el dueño, el encargado o Full House."
      />
    );
  const { facts, property, domains } = await setupFacts(
    await createClient(),
    p,
    await canSeeFinance(ctx, p),
  );
  const groups = setupGroups(facts);
  const steps = groups.flatMap((g) => g.steps);
  const done = steps.filter((s) => s.done).length;
  const next = nextStep(groups);

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Puesta en marcha"
        description={`Lo que hace falta para que ${p.name} empiece a trabajar. Se marca solo a medida que lo cargás.`}
      />
      {creado && (
        <p
          role="status"
          className="rounded-lg border border-success/40 bg-success/10 px-4 py-3 text-sm"
        >
          Alojamiento creado. Ya está elegido arriba.
        </p>
      )}

      <div
        className="rounded-xl border border-border bg-card p-4 sm:p-5"
        data-testid="setup-progress"
      >
        <p className="font-medium">
          {done} de {steps.length} pasos listos
        </p>
        <div
          role="progressbar"
          aria-label="Avance de la puesta en marcha"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={done}
          className="mt-2 h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${(done / steps.length) * 100}%` }}
          />
        </div>
        {next?.href && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              Sigue: <strong>{next.title}</strong>
            </p>
            <ButtonLink href={next.href}>{next.action}</ButtonLink>
          </div>
        )}
      </div>

      {groups.map((g) => (
        <Section key={g.title} title={g.title}>
          <ul className="divide-y divide-border">
            {g.steps.map((s) => (
              <li
                key={s.key}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0"
                data-testid={`setup-${s.key}`}
                data-done={s.done}
              >
                {s.done ? (
                  <CheckCircle2
                    className="size-5 shrink-0 text-success"
                    aria-label="Listo"
                  />
                ) : (
                  <Circle
                    className="size-5 shrink-0 text-muted-foreground"
                    aria-label="Falta"
                  />
                )}
                <div className="min-w-0 flex-1 basis-52">
                  <p className="font-medium">{s.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {!s.done && s.progress ? s.progress : s.help}
                  </p>
                </div>
                {s.href && (
                  <ButtonLink
                    href={s.href}
                    variant={s.done ? "ghost" : "outline"}
                    size="sm"
                    aria-label={`${s.done ? "Ver" : s.action}: ${s.title}`}
                  >
                    {s.done ? "Ver" : s.action}
                  </ButtonLink>
                )}
              </li>
            ))}
          </ul>
        </Section>
      ))}

      <div id="ficha" className="scroll-mt-20">
        <Section title="Ficha del alojamiento" testId="setup-profile">
          <ActionForm
            keep
            action={saveProfileAction}
            submit="Guardar ficha"
            hidden={{ propertyId: p.id }}
            testId="setup-profile-form"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre" htmlFor="setup-name">
                <Input
                  id="setup-name"
                  name="name"
                  defaultValue={property.name}
                  required
                />
              </Field>
              <Field label="Tipo" htmlFor="setup-type">
                <select
                  id="setup-type"
                  name="type"
                  defaultValue={property.type}
                  className={SELECT}
                >
                  {Object.entries(TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Ciudad" htmlFor="setup-city">
                <Input
                  id="setup-city"
                  name="city"
                  defaultValue={property.city ?? ""}
                  required
                />
              </Field>
              <Field label="Provincia" htmlFor="setup-province">
                <Input
                  id="setup-province"
                  name="province"
                  defaultValue={property.province ?? ""}
                  required
                />
              </Field>
            </div>
          </ActionForm>
        </Section>
      </div>

      <div id="web" className="scroll-mt-20">
        <Section title="Web del hotel" testId="setup-web">
          <ActionForm
            keep
            action={saveDomainsAction}
            submit="Guardar web"
            hidden={{ propertyId: p.id }}
            testId="setup-web-form"
          >
            <Field
              label="Dirección de su web"
              htmlFor="setup-domains"
              hint="Si tiene más de una, separalas con una coma. Solo esas direcciones pueden mandarnos visitas y consultas."
            >
              <Input
                key={domains.join()} // al guardar muestra la dirección ya limpia
                id="setup-domains"
                name="domains"
                defaultValue={domains.join(", ")}
                placeholder="mihotel.com"
                autoCapitalize="none"
              />
            </Field>
          </ActionForm>
          <div className="mt-4">
            <CopyField
              label="Código para pegar en la web"
              value={`<script src="${appUrl()}/t.js" data-property="${property.slug}" async></script>`}
              testId="setup-script"
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              Pasáselo a quien maneja la web: va en todas las páginas. Con esto
              se sabe de qué anuncio vino cada consulta.
            </p>
          </div>
        </Section>
      </div>
    </div>
  );
}
