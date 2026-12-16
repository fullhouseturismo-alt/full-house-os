// Email: las campañas del alojamiento, cómo le fue a cada una y el alta de una nueva.
import type { Metadata } from "next";
import { Mail } from "lucide-react";
import Link from "next/link";
import { pct } from "@/components/ads/parts";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { BASE_TEMPLATES } from "@/domain/email/content";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createCampaignAction } from "./actions";
import {
  bookingsConfidence,
  CAMPAIGN_STATUS,
  EMAIL_TABS,
  loadStats,
  type Stats,
} from "./data";
import { OnlyManagers } from "./parts";

export const metadata: Metadata = { title: "Email" };

export default async function EmailPage({ searchParams }: PageProps<"/email">) {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Mail />}
        title="Email"
        description="Elegí un alojamiento para ver sus campañas."
      />
    );
  const db = await createClient();
  const [{ data: campaigns }, stats, { data: templates }] = await Promise.all([
    db
      .from("email_campaigns")
      .select("id, name, status, scheduled_at, sent_at, segments(name)")
      .eq("property_id", current.id)
      .order("created_at", { ascending: false })
      .limit(100),
    loadStats(db, current.id),
    db
      .from("email_templates")
      .select("id, name")
      .eq("property_id", current.id)
      .order("name"),
  ]);
  const template = textParam((await searchParams).plantilla);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Email"
        description="Campañas a huéspedes que aceptaron recibir novedades. El canal más barato para que vuelvan."
      />
      <Tabs items={EMAIL_TABS} current="/email" />
      {current.isDemo && (
        <p className="text-xs text-muted-foreground" data-testid="demo-note">
          Datos de demostración. Los envíos que hagas acá son simulados: a
          ningún huésped le llega un email.
        </p>
      )}
      <Section title="Nueva campaña" testId="nueva-campana">
        {canManage(ctx, current.orgId, current.id) ? (
          <ActionForm
            action={createCampaignAction}
            submit="Crear campaña"
            hidden={{ propertyId: current.id }}
            testId="crear-campana"
            keep
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre" htmlFor="name">
                <Input
                  id="name"
                  name="name"
                  required
                  maxLength={120}
                  placeholder="Escapada de marzo"
                />
              </Field>
              <Field label="Empezar desde" htmlFor="template">
                <NativeSelect
                  id="template"
                  name="template"
                  className="w-full"
                  defaultValue={template || BASE_TEMPLATES[0]!.key}
                >
                  {BASE_TEMPLATES.map((t) => (
                    <NativeSelectOption key={t.key} value={t.key}>
                      {t.name}
                    </NativeSelectOption>
                  ))}
                  {(templates ?? []).map((t) => (
                    <NativeSelectOption key={t.id} value={t.id}>
                      {t.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </div>
          </ActionForm>
        ) : (
          <OnlyManagers />
        )}
      </Section>

      <Section title="Campañas">
        {!campaigns?.length ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay campañas. Creá la primera acá arriba.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {campaigns.map((c) => {
              const s = stats.get(c.id);
              const at =
                c.status === "scheduled"
                  ? c.scheduled_at &&
                    `Sale el ${formatDateTime(c.scheduled_at)}`
                  : c.sent_at && formatDateTime(c.sent_at);
              return (
                <li
                  key={c.id}
                  className="space-y-2 py-4 first:pt-0"
                  data-testid="campana"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link
                      href={`/email/${c.id}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {c.name}
                    </Link>
                    <Badge
                      variant={c.status === "sent" ? "default" : "outline"}
                    >
                      {CAMPAIGN_STATUS[c.status] ?? c.status}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[c.segments?.name, at].filter(Boolean).join(" · ") ||
                      "Sin segmento"}
                  </p>
                  {s && s.recipients > 0 && <Results s={s} />}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}

function Results({ s }: { s: Stats }) {
  const out = s.sent + s.simulated;
  const of = (n: number) => (out ? `${n} (${pct(n / out)})` : String(n));
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
      <Item
        label={s.simulated ? "Enviados (simulado)" : "Enviados"}
        value={String(out)}
        level={s.simulated ? "hypothesis" : "verified"}
      />
      <Item label="Aperturas" value={of(s.opened)} level="proxy" />
      <Item label="Clics" value={of(s.clicked)} level="verified" />
      <Item
        label="Reservas"
        value={
          s.bookings
            ? [
                s.bookings,
                Number(s.revenue_ars_cents) > 0 &&
                  formatMoney(Number(s.revenue_ars_cents), "ARS"),
                Number(s.revenue_usd_cents) > 0 &&
                  formatMoney(Number(s.revenue_usd_cents), "USD"),
              ]
                .filter(Boolean)
                .join(" · ")
            : "0"
        }
        level={bookingsConfidence(s)}
      />
    </dl>
  );
}

function Item({
  label,
  value,
  level,
}: {
  label: string;
  value: string;
  level: "verified" | "proxy" | "hypothesis";
}) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 flex flex-wrap items-center gap-1.5 font-medium">
        {value} <ConfidenceBadge level={level} />
      </dd>
    </div>
  );
}
