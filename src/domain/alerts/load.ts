// Lee de la base lo que necesitan los avisos de un alojamiento y lleva la cuenta de cuáles están
// silenciados o ya se mandaron. Los avisos se calculan en el momento: no quedan viejos en una tabla.
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiSpendThisMonth, budgetLimitMicros } from "@/ai/client";
import { addDays } from "@/domain/booking/stay";
import {
  connectionHealth,
  PROVIDER_LABEL,
  type ChannelProvider,
  type ConnectionStatus,
  type SyncStatus,
} from "@/domain/channels/health-view";
import { isFatigued, lowest } from "@/domain/metrics/ads";
import { PanelData } from "@/domain/revenue/panel";
import { CHEAPER_OUTCOMES, cheaperDates } from "@/domain/sales/price-match";
import { toLocalDateString } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import {
  alertsFrom,
  WAITING_MINUTES,
  type AdCost,
  type Alert,
  type AlertFacts,
} from "./rules";

type Db = SupabaseClient<Database>;
const DAY = 86_400_000;
const ago = (now: Date, ms: number) =>
  new Date(now.getTime() - ms).toISOString();

function must<T>(
  what: string,
  r: { data: T; error: { message: string } | null },
): T {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data;
}

async function adFacts(
  db: Db,
  propertyId: string,
  orgId: string,
  isDemo: boolean,
  now: Date,
) {
  const accounts = must(
    "cuentas publicitarias",
    await db
      .from("ad_accounts")
      .select("id, name, platform, currency, timezone")
      .eq("property_id", propertyId)
      .neq("status", "disconnected")
      .order("id")
      .limit(20),
  )!;
  const ads: AdCost[] = [];
  const tired: { id: string; name: string }[] = [];
  for (const a of accounts) {
    const newest = must(
      "pauta",
      await db
        .from("ad_insights_daily")
        .select("date")
        .eq("ad_account_id", a.id)
        .order("date", { ascending: false })
        .limit(1),
    )![0]?.date;
    if (!newest) continue;
    // Igual que en Pauta: hasta ayer, porque el día de hoy está a medio gastar. La demo llega hasta su
    // último día cargado.
    const yesterday = addDays(toLocalDateString(now, a.timezone), -1);
    const to = isDemo && newest < yesterday ? newest : yesterday;
    const range = async (from: string, until: string) => {
      const [spend, leads] = await Promise.all([
        fetchAllPages((x, y) =>
          db
            .rpc("ad_spend", { p_account_id: a.id, p_from: from, p_to: until })
            .range(x, y),
        ),
        fetchAllPages((x, y) =>
          db
            .rpc("ad_leads", {
              p_property_id: propertyId,
              p_from: from,
              p_to: until,
            })
            .range(x, y),
        ),
      ]);
      const error = spend.error ?? leads.error;
      if (error || !spend.data || !leads.data) throw new Error("pauta");
      const mine = leads.data.filter(
        (l) => l.platform === a.platform && l.qualified,
      );
      return {
        spendCents: spend.data
          .filter((s) => s.level === "campaign")
          .reduce((t, s) => t + Number(s.spend_cents), 0),
        qualified: mine.length,
        labels: mine.map((l) => l.origin_confidence),
      };
    };
    const [recent, before, daily] = await Promise.all([
      range(addDays(to, -6), to),
      range(addDays(to, -34), addDays(to, -7)),
      fetchAllPages((x, y) =>
        db
          .from("ad_insights_daily")
          .select(
            "external_id, date, frequency, impressions, outbound_clicks, video_3s_views",
          )
          .eq("ad_account_id", a.id)
          .eq("level", "ad")
          .gte("date", addDays(to, -13))
          .lte("date", to)
          .order("external_id")
          .order("date")
          .range(x, y),
      ),
    ]);
    if (daily.error) throw new Error("anuncios");
    ads.push({
      accountId: a.id,
      name: a.name ?? "la cuenta publicitaria",
      currency: a.currency === "USD" ? "USD" : "ARS",
      recent,
      before,
      confidence: lowest([...recent.labels, ...before.labels]),
    });
    const byAd = Map.groupBy(daily.data, (d) => d.external_id);
    // Solo los que siguen corriendo: uno apagado no hace falta renovarlo.
    const ids = [...byAd]
      .filter(([, days]) => days.at(-1)!.date === to && isFatigued(days))
      .map(([id]) => id);
    if (ids.length) {
      const names = must(
        "anuncios",
        await db
          .from("ads")
          .select("external_id, name")
          .eq("org_id", orgId)
          .in("external_id", ids)
          .limit(200),
      )!;
      tired.push(
        ...ids.map((id) => ({
          id,
          name: names.find((x) => x.external_id === id)?.name ?? "un anuncio",
        })),
      );
    }
  }
  return { ads, tired };
}

async function ruleFacts(
  db: Db,
  propertyId: string,
  now: Date,
): Promise<AlertFacts["adRules"]> {
  const rows = must(
    "reglas",
    await db
      .from("rule_runs")
      .select(
        "rule_id, target_name, action_taken, automation_rules!inner(name, property_id, mode, active)",
      )
      .eq("automation_rules.property_id", propertyId)
      .eq("automation_rules.mode", "live")
      .eq("automation_rules.active", true)
      .eq("matched", true)
      .eq("dry_run", false)
      .gte("evaluated_at", ago(now, DAY))
      .order("evaluated_at", { ascending: false })
      .limit(200),
  )!;
  return [...Map.groupBy(rows, (r) => r.rule_id)].map(([id, list]) => ({
    id,
    name: list[0]!.automation_rules.name,
    targets: [...new Set(list.map((r) => r.target_name ?? "un anuncio"))],
    failed: list.some((r) => r.action_taken === "failed"),
  }));
}

async function unpaidLinks(db: Db, propertyId: string, now: Date) {
  const rows = must(
    "cotizaciones",
    await db
      .from("quotes")
      .select("id, opportunity_id")
      .eq("property_id", propertyId)
      .not("payment_link", "is", null)
      .is("paid_at", null)
      .in("status", ["sent", "expired"])
      .gte("created_at", ago(now, 7 * DAY))
      .lte("created_at", ago(now, DAY))
      .order("id")
      .limit(1000),
  )!;
  // Si la misma persona pagó otra cotización, ese link viejo ya no importa.
  const ids = [...new Set(rows.flatMap((r) => r.opportunity_id ?? []))];
  if (!ids.length) return rows.length;
  const paid = new Set(
    must(
      "cotizaciones",
      await db
        .from("quotes")
        .select("opportunity_id")
        .in("opportunity_id", ids.slice(0, 200))
        .not("paid_at", "is", null)
        .limit(1000),
    )!.map((r) => r.opportunity_id),
  );
  return rows.filter((r) => !r.opportunity_id || !paid.has(r.opportunity_id))
    .length;
}

async function budgetFacts(
  db: Db,
  propertyId: string,
  orgId: string,
  currency: string,
  now: Date,
) {
  const rows = must(
    "presupuestos",
    await db
      .from("budgets")
      .select("kind, monthly_limit_cents, alert_pct, property_id")
      .eq("org_id", orgId)
      .in("kind", ["ai", "whatsapp"])
      .or(`property_id.eq.${propertyId},property_id.is.null`)
      .order("property_id", { nullsFirst: false }),
  )!;
  const out: AlertFacts["budgets"] = [];
  for (const kind of ["ai", "whatsapp"] as const) {
    const b = rows.find((r) => r.kind === kind);
    if (!b) continue;
    let used = 0;
    if (kind === "ai") used = await aiSpendThisMonth(db, propertyId);
    else {
      const month = `${now.toISOString().slice(0, 7)}-01T00:00:00Z`;
      const sent = await fetchAllPages((x, y) =>
        db
          .from("messages")
          .select("cost_micros, conversations!inner(property_id)")
          .eq("conversations.property_id", propertyId)
          .gt("cost_micros", 0)
          .gte("created_at", month)
          .order("id")
          .range(x, y),
      );
      if (sent.error) throw new Error("mensajes");
      used = sent.data.reduce((t, m) => t + Number(m.cost_micros), 0);
    }
    out.push({
      kind,
      used,
      limit: budgetLimitMicros(Number(b.monthly_limit_cents), currency),
      alertPct: b.alert_pct,
    });
  }
  return out;
}

async function channelFacts(db: Db, propertyId: string, now: Date) {
  const [connections, logs] = await Promise.all([
    db
      .from("channel_connections")
      .select("id, provider, status, last_push_at, last_pull_at, last_error")
      .eq("property_id", propertyId)
      .neq("status", "disconnected")
      .limit(20),
    db
      .from("ari_sync_log")
      .select("connection_id, status")
      .eq("property_id", propertyId)
      .order("at", { ascending: false })
      .limit(50),
  ]);
  const last = must("canales", logs)!;
  return must("canales", connections)!.flatMap((c) => {
    const h = connectionHealth(
      {
        provider: c.provider as ChannelProvider,
        status: c.status as ConnectionStatus,
        lastPushAt: c.last_push_at,
        lastPullAt: c.last_pull_at,
        lastSyncStatus:
          (last.find((l) => l.connection_id === c.id)?.status as
            SyncStatus | undefined) ?? null,
        lastError: c.last_error,
      },
      now,
    );
    return h.level === "warning" || h.level === "error"
      ? [
          {
            id: c.id,
            name: PROVIDER_LABEL[c.provider as ChannelProvider],
            level: h.level,
            text: h.text,
          },
        ]
      : [];
  });
}

async function cheaperFacts(db: Db, propertyId: string, today: string) {
  const rows = must(
    "precios de Booking",
    await db
      .from("price_matches")
      .select("conversation_id, check_in, check_out")
      .eq("property_id", propertyId)
      .in("outcome", CHEAPER_OUTCOMES)
      .gt("check_out", today)
      .order("created_at", { ascending: false })
      .limit(500),
  )!;
  return cheaperDates(
    rows.flatMap((r) =>
      r.conversation_id
        ? [
            {
              conversationId: r.conversation_id,
              checkIn: r.check_in,
              checkOut: r.check_out,
            },
          ]
        : [],
    ),
    today,
  );
}

export async function loadAlertFacts(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<AlertFacts> {
  const p = must(
    "alojamiento",
    await db
      .from("properties")
      .select("org_id, currency, timezone, is_demo")
      .eq("id", propertyId)
      .single(),
  )!;
  const today = toLocalDateString(now, p.timezone);
  const [
    ad,
    adRules,
    waiting,
    panel,
    pulses,
    links,
    budgets,
    channels,
    cheaper,
  ] = await Promise.all([
    adFacts(db, propertyId, p.org_id, p.is_demo, now),
    ruleFacts(db, propertyId, now),
    db
      .from("conversations")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propertyId)
      .eq("awaiting_reply", true)
      .eq("status", "open")
      .lte("last_inbound_at", ago(now, WAITING_MINUTES * 60_000))
      .gte("last_inbound_at", ago(now, 7 * DAY)),
    db.rpc("revenue_panel", {
      p_property_id: propertyId,
      p_from: addDays(today, -6),
      p_to: today,
    }),
    db
      .from("survey_responses")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propertyId)
      .lte("score", 3)
      .gte("created_at", ago(now, 7 * DAY)),
    unpaidLinks(db, propertyId, now),
    budgetFacts(db, propertyId, p.org_id, p.currency, now),
    channelFacts(db, propertyId, now),
    cheaperFacts(db, propertyId, today),
  ]);
  if (waiting.error || pulses.error || panel.error)
    throw new Error("No se pudieron leer los avisos");
  const response = PanelData.parse(panel.data).response;
  return {
    ads: ad.ads,
    tiredAds: ad.tired,
    adRules,
    waiting: waiting.count ?? 0,
    response: { answered: response.answered, medianSeconds: response.median },
    lowPulses: pulses.count ?? 0,
    unpaidLinks: links,
    budgets,
    channels,
    bookingCheaper: cheaper,
  };
}

const money = (cents: number, currency: "ARS" | "USD") =>
  formatMoney(cents, currency, { cents: "never" });

export async function loadAlerts(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<{
  active: Alert[];
  snoozed: (Alert & { until: string })[];
  notified: Set<string>;
  budgets: AlertFacts["budgets"];
}> {
  const [facts, states] = await Promise.all([
    loadAlertFacts(db, propertyId, now),
    db
      .from("alert_states")
      .select("key, snoozed_until, notified_at")
      .eq("property_id", propertyId)
      .limit(500),
  ]);
  const byKey = new Map(must("avisos", states)!.map((s) => [s.key, s]));
  const active: Alert[] = [];
  const snoozed: (Alert & { until: string })[] = [];
  for (const a of alertsFrom(facts, money)) {
    const until = byKey.get(a.key)?.snoozed_until;
    if (until && new Date(until) > now) snoozed.push({ ...a, until });
    else active.push(a);
  }
  return {
    active,
    snoozed,
    budgets: facts.budgets,
    notified: new Set(
      [...byKey.values()].filter((s) => s.notified_at).map((s) => s.key),
    ),
  };
}
