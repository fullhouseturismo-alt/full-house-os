// Lecturas de la Consola: por alojamiento, los números del mes, la pauta, el asistente y los avisos.
import "server-only";
import { loadAlerts } from "@/domain/alerts/load";
import { assistantHealth } from "@/domain/console/portfolio";
import { adMetrics, NO_SPEND, type LeadFacts } from "@/domain/metrics/ads";
import { kpisOf, type Month } from "@/domain/revenue/panel";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { PanelProperty } from "@/lib/auth";
import { fetchAllPages } from "@/lib/supabase/pages";
import { ReadError } from "@/lib/supabase/strict-reads";
import type { createClient } from "@/lib/supabase/server";
import { loadPanel } from "../revenue/data";

type Db = Awaited<ReturnType<typeof createClient>>;
const WEEK = 7 * 86_400_000;

/** Pauta del mes, de todas las cuentas en la moneda del alojamiento. */
async function monthAds(db: Db, propertyId: string, month: Month, cur: string) {
  const range = { p_from: month.from, p_to: month.to };
  const { data: accounts } = await db
    .from("ad_accounts")
    .select("id, platform, currency")
    .eq("property_id", propertyId)
    .neq("status", "disconnected")
    .order("id");
  const mine = (accounts ?? []).filter((a) => a.currency === cur);
  if (!mine.length) return null;
  const [leads, ...spend] = await Promise.all([
    fetchAllPages((a, b) =>
      db.rpc("ad_leads", { p_property_id: propertyId, ...range }).range(a, b),
    ),
    ...mine.map((x) =>
      fetchAllPages((a, b) =>
        db.rpc("ad_spend", { p_account_id: x.id, ...range }).range(a, b),
      ),
    ),
  ]);
  const total = spend
    .flatMap((s) => s.data ?? [])
    .filter((s) => s.level === "campaign")
    .reduce((t, s) => t + Number(s.spend_cents), 0);
  const platforms = new Set(mine.map((a) => a.platform));
  return adMetrics(
    { ...NO_SPEND, spend_cents: total },
    ((leads.data ?? []) as LeadFacts[]).filter((l) =>
      platforms.has(l.platform as "meta"),
    ),
    cur === "USD" ? "USD" : "ARS",
  );
}

export async function loadCard(db: Db, p: PanelProperty, month: Month) {
  const since = new Date(Date.now() - WEEK).toISOString();
  const runs = (failed: boolean) => {
    const q = db
      .from("ai_runs")
      .select("id", { count: "exact", head: true })
      .eq("property_id", p.id)
      .eq("purpose", "seller_reply")
      .gte("created_at", since);
    return failed ? q.eq("success", false) : q;
  };
  const [panel, prop, alerts, total, failed, questions] = await Promise.all([
    loadPanel(db, p.id, month.from, month.to),
    db
      .from("properties")
      .select("type, province, settings")
      .eq("id", p.id)
      .single(),
    loadAlerts(db, p.id),
    runs(false),
    runs(true),
    db
      .from("bot_unknown_questions")
      .select("id", { count: "exact", head: true })
      .eq("property_id", p.id)
      .eq("status", "open"),
  ]);
  const ads = await monthAds(db, p.id, month, panel.currency);
  const k = kpisOf(panel);
  const high = alerts.active.filter((a) => a.severity === "high").length;
  return {
    p,
    d: panel,
    k,
    ads,
    alerts: alerts.active,
    budgets: alerts.budgets,
    high,
    medium: alerts.active.length - high,
    occupancy: k.occupancy,
    health: assistantHealth({
      mode: botSettingsFrom(prop.data!.settings).mode,
      runs: total.count ?? 0,
      failed: failed.count ?? 0,
      questions: questions.count ?? 0,
    }),
    compare: {
      id: p.id,
      type: prop.data!.type,
      province: prop.data!.province,
      isDemo: p.isDemo,
      currency: panel.currency,
      occupancy: k.occupancy,
      adrCents: k.adrCents,
      directShare: k.directShare,
      depositRate: k.depositRate,
    },
  };
}
export type Card = Awaited<ReturnType<typeof loadCard>>;

/** De a pocos: pedir todos los alojamientos a la vez ahoga a la base. */
const AT_ONCE = 3;

/** Si uno no se puede leer, va a `failed` y el resto se muestra igual. */
export async function loadCards(
  db: Db,
  properties: readonly PanelProperty[],
  month: Month,
) {
  const cards: Card[] = [];
  const failed: PanelProperty[] = [];
  for (let i = 0; i < properties.length; i += AT_ONCE)
    await Promise.all(
      properties.slice(i, i + AT_ONCE).map(async (p) => {
        try {
          cards.push(await loadCard(db, p, month));
        } catch (e) {
          // Ya quedó registrada en Sentry al fallar la lectura.
          if (!(e instanceof ReadError)) throw e;
          failed.push(p);
        }
      }),
    );
  return { cards, failed };
}
