// Fechas flojas: los tramos de las próximas 2 a 8 semanas por debajo de la ocupación objetivo, cada
// uno con su campaña de email lista para aprobar con un toque (dueño, encargado o Full House). Nunca
// baja el precio. Abajo, el armado de la campaña de reactivación para temporada baja.
import type { Metadata } from "next";
import { Bell } from "lucide-react";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { LEVER_TEXT, type Lever } from "@/domain/contact/gaps";
import { SEASONS } from "@/domain/email/segments";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { OnlyManagers } from "../../email/parts";
import {
  approveGapAction,
  dismissGapAction,
  reactivationAction,
  scanGapsAction,
} from "../actions";
import { CONTACT_TABS, loadPolicy, loadProposals } from "../data";

export const metadata: Metadata = { title: "Fechas flojas" };

const STATUS: Record<string, string> = {
  proposed: "Para aprobar",
  approved: "Aprobada",
  dismissed: "Descartada",
  expired: "Vencida",
};

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Ocupación de una parte del tramo contra su objetivo; resaltada si quedó abajo. */
function Part({
  label,
  value,
  target,
}: {
  label: string;
  value: number | null;
  target: number;
}) {
  if (value === null) return null;
  const low = Number(value) < target;
  return (
    <span
      className={low ? "font-medium text-destructive" : "text-muted-foreground"}
    >
      {label}: {pct(Number(value))} de {pct(target)}
      {low ? " (floja)" : ""}
    </span>
  );
}
const day = (d: string) => formatDate(d, "UTC");

export default async function GapFillPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Bell />}
        title="Fechas flojas"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const [proposals, policy] = await Promise.all([
    loadProposals(db, current.id),
    loadPolicy(db, current.id),
  ]);
  const editable = canManage(ctx, current.orgId, current.id);
  const open = proposals.filter((p) => p.status === "proposed");
  const past = proposals.filter((p) => p.status !== "proposed");

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Fechas flojas"
        description={`Todos los días a las 7 se mira la ocupación desde dentro de una semana hasta los próximos ${policy.gap_horizon_days} días. Si los días de semana quedan por debajo del ${pct(policy.occupancy_target)} o el fin de semana por debajo del ${pct(policy.weekend_occupancy_target)}, se propone una campaña para quienes suelen venir en esa época. Sin bajar el precio. Los objetivos y los días se cambian en Reglas.`}
      />
      <Tabs items={CONTACT_TABS} current="/contacto/fechas-flojas" />
      {current.isDemo && (
        <p className="text-xs text-muted-foreground" data-testid="demo-note">
          Datos de demostración. Al aprobar, ningún huésped recibe el email.
        </p>
      )}

      <Section title="Para aprobar" testId="propuestas">
        {editable && (
          <ActionForm
            action={scanGapsAction}
            submit="Buscar fechas flojas ahora"
            hidden={{ propertyId: current.id }}
            variant="outline"
            testId="buscar-fechas"
            className="mb-4"
          />
        )}
        {open.length === 0 ? (
          <p
            className="text-sm text-muted-foreground"
            data-testid="sin-propuestas"
          >
            No hay fechas flojas para aprobar.
          </p>
        ) : (
          <ul className="space-y-3">
            {open.map((p) => (
              <li
                key={p.id}
                className="rounded-lg border p-3"
                data-testid="propuesta"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">
                    Del {day(p.date_from)} al {day(p.date_to)}
                  </p>
                  <ConfidenceBadge level="verified" />
                </div>
                <div
                  className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm"
                  data-testid="ocupacion"
                >
                  {p.weekday_occupancy === null &&
                  p.weekend_occupancy === null ? (
                    <span>
                      Ocupación {pct(Number(p.occupancy))} de{" "}
                      {pct(Number(p.target))}
                    </span>
                  ) : (
                    <>
                      <Part
                        label="Días de semana"
                        value={p.weekday_occupancy}
                        target={Number(p.target)}
                      />
                      <Part
                        label="Fin de semana"
                        value={p.weekend_occupancy}
                        target={Number(p.weekend_target ?? p.target)}
                      />
                    </>
                  )}
                </div>
                <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="inline text-muted-foreground">
                      Noches libres:{" "}
                    </dt>
                    <dd className="inline">{p.free_nights}</dd>
                  </div>
                  <div>
                    <dt className="inline text-muted-foreground">Palanca: </dt>
                    <dd className="inline">
                      {LEVER_TEXT[p.lever as Lever] ?? p.lever}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-muted-foreground">A quién: </dt>
                    <dd className="inline">
                      {p.segments?.name ??
                        `Vinieron en ${SEASONS[p.season as keyof typeof SEASONS] ?? p.season}`}
                    </dd>
                  </div>
                  <div>
                    <dt className="inline text-muted-foreground">Asunto: </dt>
                    <dd className="inline">
                      {p.email_campaigns?.subject ?? "Sin asunto"}
                    </dd>
                  </div>
                </dl>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {editable ? (
                    <>
                      <ActionForm
                        action={approveGapAction}
                        submit="Aprobar y mandar"
                        hidden={{ propertyId: current.id, proposalId: p.id }}
                        testId="aprobar-propuesta"
                        className=""
                        size="sm"
                      />
                      {p.campaign_id && (
                        <Link
                          href={`/email/${p.campaign_id}`}
                          className="text-sm underline underline-offset-4"
                          data-testid="editar-email"
                        >
                          Ver o cambiar el email
                        </Link>
                      )}
                      <ActionForm
                        action={dismissGapAction}
                        submit="Descartar"
                        hidden={{ propertyId: current.id, proposalId: p.id }}
                        variant="ghost"
                        size="sm"
                        className=""
                        testId="descartar-propuesta"
                      />
                    </>
                  ) : (
                    <OnlyManagers />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      {past.length > 0 && (
        <Section title="Ya decididas" testId="decididas">
          <ul className="space-y-1 text-sm">
            {past.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2">
                <span>
                  Del {day(p.date_from)} al {day(p.date_to)}
                </span>
                <Badge variant="outline">{STATUS[p.status] ?? p.status}</Badge>
                {p.campaign_id && p.status === "approved" && (
                  <Link
                    href={`/email/${p.campaign_id}`}
                    className="underline underline-offset-4"
                  >
                    Ver resultados
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Reactivación en temporada baja" testId="reactivacion">
        <p className="mb-3 text-sm text-muted-foreground">
          Arma un email para los huéspedes que no vuelven hace tiempo, no tienen
          reserva y aceptaron recibir emails. Queda como borrador para que lo
          revises antes de mandarlo.
        </p>
        {editable ? (
          <ActionForm
            action={reactivationAction}
            submit="Armar campaña de reactivación"
            hidden={{ propertyId: current.id }}
            testId="armar-reactivacion"
            className="flex flex-wrap items-end gap-3"
          >
            <Field label="No vienen hace más de" htmlFor="months">
              <NativeSelect id="months" name="months" defaultValue="12">
                <NativeSelectOption value="6">6 meses</NativeSelectOption>
                <NativeSelectOption value="12">12 meses</NativeSelectOption>
                <NativeSelectOption value="18">18 meses</NativeSelectOption>
                <NativeSelectOption value="24">24 meses</NativeSelectOption>
              </NativeSelect>
            </Field>
          </ActionForm>
        ) : (
          <OnlyManagers />
        )}
      </Section>
    </div>
  );
}
