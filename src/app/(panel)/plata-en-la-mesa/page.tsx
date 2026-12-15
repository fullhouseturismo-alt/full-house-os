import type { Metadata } from "next";
import Link from "next/link";
import { HandCoins } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  moneyOnTable,
  type FollowupFact,
  type MoneyByCurrency,
  type QuoteFact,
} from "@/domain/metrics/money-on-table";
import { isMercadoPagoMock } from "@/integrations/mercadopago/checkout";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Plata en la mesa" };

const PERIODS = [30, 90] as const;
const DAY = 86_400_000;

function money(list: MoneyByCurrency): string {
  if (list.length === 0) return formatMoney(0, "ARS");
  return list.map((m) => formatMoney(m.cents, m.currency)).join(" + ");
}

export default async function PlataEnLaMesaPage({
  searchParams,
}: PageProps<"/plata-en-la-mesa">) {
  const ctx = await getPanelContext();
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<HandCoins />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const property = ctx.current;
  const sp = await searchParams;
  const days = textParam(sp.dias) === "90" ? 90 : 30;
  const now = new Date();
  const from = new Date(now.getTime() - days * DAY);
  // Cotizaciones que pudieron vencer o pagarse en el período (más un margen para las de la misma oportunidad).
  const lookback = new Date(from.getTime() - 30 * DAY).toISOString();

  const supabase = await createClient();
  const [quotesRes, followupsRes] = await Promise.all([
    fetchAllPages((a, b) =>
      supabase
        .from("quotes")
        .select(
          "id, opportunity_id, status, total_cents, currency, created_at, valid_until, expired_at, paid_at, guests(display_name, phone_e164), opportunities(conversation_id, lost_reason, objections, is_demo, conversations(last_inbound_at))",
        )
        .eq("property_id", property.id)
        .gte("created_at", lookback)
        .in("status", ["sent", "expired", "paid", "accepted"])
        .order("created_at", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    fetchAllPages((a, b) =>
      supabase
        .from("quote_followups")
        .select("quote_id, status, sent_at")
        .eq("property_id", property.id)
        .gte("created_at", lookback)
        .order("id")
        .range(a, b),
    ),
  ]);

  const quotes: QuoteFact[] = (quotesRes.data ?? []).map((q) => ({
    id: q.id,
    opportunityId: q.opportunity_id,
    conversationId: q.opportunities?.conversation_id ?? null,
    guestName: q.guests?.display_name ?? q.guests?.phone_e164 ?? null,
    status: q.status,
    totalCents: Number(q.total_cents),
    currency: q.currency === "USD" ? "USD" : "ARS",
    createdAt: q.created_at,
    validUntil: q.valid_until,
    expiredAt: q.expired_at,
    paidAt: q.paid_at,
    lostReason: q.opportunities?.lost_reason ?? null,
    objections: q.opportunities?.objections ?? [],
    lastInboundAt: q.opportunities?.conversations?.last_inbound_at ?? null,
    isDemo: property.isDemo || Boolean(q.opportunities?.is_demo),
  }));
  const followups: FollowupFact[] = (followupsRes.data ?? []).map((f) => ({
    quoteId: f.quote_id,
    status: f.status,
    sentAt: f.sent_at,
  }));
  const report = moneyOnTable(quotes, followups, { from, to: now }, now, {
    paymentsSimulated: isMercadoPagoMock(),
  });
  const inPlay = new Set(
    (followupsRes.data ?? [])
      .filter((f) => f.status === "scheduled")
      .map((f) => f.quote_id),
  ).size;
  const maxReason = Math.max(1, ...report.reasons.map((r) => r.count));
  const loadError = Boolean(quotesRes.error ?? followupsRes.error);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Plata en la mesa"
        description={`Cotizaciones que vencieron sin seña en los últimos ${days} días, por qué se cayeron y cuántas se salvaron con un seguimiento.`}
        actions={
          <nav
            className="flex gap-1 rounded-lg border border-border p-1 text-sm"
            aria-label="Período"
          >
            {PERIODS.map((p) => (
              <Link
                key={p}
                href={`/plata-en-la-mesa?dias=${p}`}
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
        }
      />

      {report.hasDemo && (
        <p
          className="mt-3 text-xs text-muted-foreground"
          data-testid="demo-note"
        >
          Datos de demostración: los montos y nombres no son reales.
        </p>
      )}
      {loadError && (
        <p className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm">
          No se pudieron leer todos los datos. Probá recargar la página.
        </p>
      )}

      <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          testId="card-on-table"
          label="Plata en la mesa"
          value={money(report.onTable.totals)}
          detail={`${report.onTable.count} ${report.onTable.count === 1 ? "cotización vencida" : "cotizaciones vencidas"} sin seña`}
          confidence={report.onTable.confidence}
        />
        <Stat
          testId="card-recovered"
          label="Recuperado por seguimiento"
          value={money(report.recovered.totals)}
          detail={`${report.recovered.count} ${report.recovered.count === 1 ? "seña pagada" : "señas pagadas"} después de un seguimiento`}
          confidence={report.recovered.confidence}
        />
        <Stat
          testId="card-with-followup"
          label="Vencidas con seguimiento"
          value={`${report.withFollowup.count} de ${report.withFollowup.of}`}
          detail="Recibieron al menos un mensaje de seguimiento"
          confidence={report.withFollowup.confidence}
        />
        <Stat
          testId="card-in-play"
          label="Con seguimiento en curso"
          value={String(inPlay)}
          detail="Cotizaciones vigentes con pasos programados"
          confidence="verified"
        />
      </section>

      <section className="mt-8" aria-labelledby="motivos">
        <h2
          id="motivos"
          className="flex items-center gap-2 font-heading text-lg font-semibold"
        >
          Por qué se cayeron{" "}
          <ConfidenceBadge level={report.reasonsConfidence} />
        </h2>
        <p className="text-sm text-muted-foreground">
          Motivo de la oportunidad perdida, si no la última objeción anotada, si
          no si el huésped contestó o no.
        </p>
        {report.reasons.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            No hay cotizaciones vencidas en el período.
          </p>
        ) : (
          <ul className="mt-3 space-y-2" data-testid="reasons">
            {report.reasons.map((r) => (
              <li
                key={r.reason}
                className="rounded-lg border border-border bg-card p-3"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="font-medium">{r.reason}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {r.count} · {money(r.totals)}
                  </span>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-muted" aria-hidden>
                  <div
                    className="h-1.5 rounded-full bg-foreground/70"
                    style={{
                      width: `${Math.round((r.count / maxReason) * 100)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-8" aria-labelledby="detalle">
        <h2
          id="detalle"
          className="flex items-center gap-2 font-heading text-lg font-semibold"
        >
          Detalle <ConfidenceBadge level={report.onTable.confidence} />
        </h2>
        {report.rows.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Nada para mostrar en este período.
          </p>
        ) : (
          <ul
            className="mt-3 divide-y divide-border rounded-xl border border-border bg-card"
            data-testid="quotes-list"
          >
            {report.rows.map((r) => (
              <li
                key={r.quoteId}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{r.guestName}</p>
                  <p className="text-xs text-muted-foreground">
                    Venció el {formatDate(r.expiredOn)} · {r.reason}
                    {r.followupsSent > 0
                      ? ` · ${r.followupsSent} ${r.followupsSent === 1 ? "seguimiento" : "seguimientos"}`
                      : " · sin seguimiento"}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-medium tabular-nums">
                    {formatMoney(r.totalCents, r.currency)}
                  </span>
                  {r.conversationId && (
                    <Link
                      href={`/bandeja?c=${r.conversationId}`}
                      className="text-xs underline underline-offset-2"
                    >
                      Ver conversación
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({
  testId,
  label,
  value,
  detail,
  confidence,
}: {
  testId: string;
  label: string;
  value: string;
  detail: string;
  confidence: "verified" | "proxy" | "hypothesis";
}) {
  return (
    <div
      className="rounded-xl border border-border bg-card p-4"
      data-testid={testId}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{label}</p>
        <ConfidenceBadge level={confidence} />
      </div>
      <p className="mt-2 text-2xl font-semibold break-words tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}
