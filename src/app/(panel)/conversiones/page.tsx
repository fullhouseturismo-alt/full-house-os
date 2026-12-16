// Conversiones: qué le devolvimos a cada plataforma (Meta, Google, TikTok, GA4), qué aceptó, qué
// rechazó y cuántas consultas llegaron con el ID de clic de un anuncio.
import type { Metadata } from "next";
import { Send } from "lucide-react";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { Section } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { ConversionPayload } from "@/domain/conversions/enqueue";
import {
  EVENT_LABEL,
  PLATFORM_LABEL,
  STATUS_LABEL,
  summarizeHealth,
} from "@/domain/conversions/health";
import { CONVERSION_KINDS, platformOf } from "@/domain/conversions/mapping";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { CONVERSATION_CHANNEL } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { resendAction, sendNowAction } from "./actions";

export const metadata: Metadata = { title: "Conversiones" };
export const maxDuration = 60;

const DAYS = 30;

export default async function ConversionesPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        className="mt-8"
        icon={<Send />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  const editable = canManage(ctx, current.orgId, current.id);
  const db = await createClient();
  // eslint-disable-next-line react-hooks/purity -- página del servidor: se arma una vez por pedido
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const list = (problems: boolean) => {
    const q = db
      .from("outbox")
      .select("id, kind, payload, status, simulated, last_error, created_at")
      .eq("property_id", current.id)
      .in("kind", [...CONVERSION_KINDS])
      .gte("created_at", since);
    return (problems ? q.in("status", ["dead", "failed"]) : q)
      .order("created_at", { ascending: false })
      .limit(problems ? 10 : 24);
  };
  const [health, coverage, latest, problems] = await Promise.all([
    db.rpc("conversion_health", { p_property_id: current.id, p_since: since }),
    db.rpc("click_id_coverage", { p_property_id: current.id, p_since: since }),
    list(false),
    list(true),
  ]);
  const platforms = summarizeHealth(health.data ?? []);
  const waiting = platforms.reduce((n, p) => n + p.waiting, 0);
  const channels = [...(coverage.data ?? [])].sort((a, b) => b.leads - a.leads);

  const item = (r: NonNullable<typeof latest.data>[number]) => {
    const p = ConversionPayload.safeParse(r.payload);
    const platform = platformOf(r.kind);
    if (!p.success || !platform) return null;
    const bad = r.status === "dead";
    return (
      <li
        key={r.id}
        className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-3"
        data-testid="conversion"
      >
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-medium">
            {EVENT_LABEL[p.data.event]}
            <span className="font-normal text-muted-foreground">
              {" "}
              hacia {PLATFORM_LABEL[platform]}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            {formatDateTime(p.data.event_time)}
            {p.data.value_cents !== null &&
              ` · ${formatMoney(p.data.value_cents, p.data.currency)}`}
          </p>
          {r.last_error && (
            <p
              className={`text-xs break-words ${bad ? "text-destructive" : "text-muted-foreground"}`}
            >
              {r.last_error}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={bad ? "destructive" : "outline"}>
            {r.status === "sent" && r.simulated
              ? "Simulada"
              : STATUS_LABEL[r.status]}
          </Badge>
          {editable && (bad || r.status === "skipped") && (
            <ActionForm
              action={resendAction}
              submit="Reenviar"
              variant="outline"
              size="sm"
              className="space-y-2"
              hidden={{ propertyId: current.id, id: r.id }}
            />
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Conversiones"
        description={`Lo que les devolvemos a las plataformas para que traigan gente que reserva. Últimos ${DAYS} días.`}
      />
      {current.isDemo && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
          Datos de demostración: estas conversiones no llegan a la cuenta de
          ningún hotel.
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {platforms.map((p) => (
          <Section
            key={p.platform}
            title={PLATFORM_LABEL[p.platform]}
            aside={<ConfidenceBadge level="verified" />}
            testId={`salud-${p.platform}`}
          >
            <dl className="grid grid-cols-3 gap-2">
              {(
                [
                  ["Enviadas", p.sent],
                  ["Aceptadas", p.accepted],
                  ["Rechazadas", p.rejected],
                ] as const
              ).map(([label, n]) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd
                    className={`font-heading text-2xl font-semibold tabular-nums ${label === "Rechazadas" && n ? "text-destructive" : ""}`}
                  >
                    {n}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-muted-foreground">
              {[
                `${p.simulated} ${p.simulated === 1 ? "simulada" : "simuladas"}`,
                `${p.waiting} en cola`,
                `${p.skipped} ${p.skipped === 1 ? "no enviada" : "no enviadas"}`,
              ].join(" · ")}
            </p>
            {p.lastSentAt && (
              <p className="mt-1 text-xs text-muted-foreground">
                Última: {formatDateTime(p.lastSentAt)}
              </p>
            )}
          </Section>
        ))}
      </div>

      {editable && (
        <Section title="Envío">
          <p className="mb-3 text-sm text-muted-foreground">
            {waiting === 0
              ? "No hay nada en cola."
              : waiting === 1
                ? "Hay 1 conversión en cola."
                : `Hay ${waiting} conversiones en cola.`}{" "}
            Salen solas cada minuto.
          </p>
          <ActionForm
            action={sendNowAction}
            submit="Enviar ahora"
            variant="outline"
            testId="enviar-ahora"
            hidden={{ propertyId: current.id }}
          />
        </Section>
      )}

      {Boolean(problems.data?.length) && (
        <Section title="Últimos errores" testId="errores">
          <ul className="divide-y divide-border">{problems.data!.map(item)}</ul>
        </Section>
      )}

      <Section
        title="Consultas con ID de clic"
        aside={<ConfidenceBadge level="verified" />}
        testId="cobertura"
      >
        <p className="mb-3 text-sm text-muted-foreground">
          Cuántas consultas nuevas llegaron con la marca del anuncio que las
          trajo. Las que entran por su cuenta no la tienen.
        </p>
        {channels.length === 0 ? (
          <p className="text-sm">Todavía no hay consultas en estos días.</p>
        ) : (
          <ul className="space-y-3">
            {channels.map((c) => {
              const pct = Math.round((c.with_click_id / c.leads) * 100);
              return (
                <li key={c.channel} className="space-y-1 text-sm">
                  <div className="flex justify-between gap-3">
                    <span>
                      {c.channel === "web"
                        ? "Web de reservas"
                        : (CONVERSATION_CHANNEL[
                            c.channel as keyof typeof CONVERSATION_CHANNEL
                          ] ?? c.channel)}
                    </span>
                    <span className="tabular-nums">
                      {c.with_click_id} de {c.leads} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="Últimas conversiones" testId="ultimas">
        {latest.data?.length ? (
          <ul className="divide-y divide-border">{latest.data.map(item)}</ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            Todavía no hay conversiones. Aparecen cuando alguien califica,
            recibe una cotización, empieza una reserva o paga la seña.
          </p>
        )}
      </Section>
      <p className="text-sm text-muted-foreground">
        Las cuentas de cada plataforma se conectan en{" "}
        <Link href="/integraciones" className="underline underline-offset-4">
          Integraciones
        </Link>
        .
      </p>
    </div>
  );
}
