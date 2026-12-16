// Lecturas de la pantalla Pauta: números de la plataforma y consultas propias de un período. Todo
// pasa por RLS (área marketing).
import "server-only";
import { addDays } from "@/domain/booking/stay";
import {
  adMetrics,
  NO_SPEND,
  type AdMetrics,
  type LeadFacts,
  type SpendFacts,
} from "@/domain/metrics/ads";
import { toLocalDateString } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;
export type Account = Pick<
  Database["public"]["Tables"]["ad_accounts"]["Row"],
  | "id"
  | "name"
  | "platform"
  | "currency"
  | "timezone"
  | "status"
  | "last_synced_at"
  | "last_error"
>;
export const PERIODS = [7, 30, 90] as const;
export const periodParam = (v: string) =>
  PERIODS.find((p) => String(p) === v) ?? 30;

export type Level = "ad" | "adset" | "campaign";
export type Range = { from: string; to: string };
type SpendRow = SpendFacts & { level: string; external_id: string };

const ADD = Object.keys(NO_SPEND) as (keyof SpendFacts)[];
function total(rows: readonly SpendRow[]): SpendFacts {
  const t = { ...NO_SPEND };
  for (const r of rows) for (const k of ADD) t[k] += Number(r[k]);
  return t;
}

export async function loadAccounts(
  db: Db,
  propertyId: string,
): Promise<Account[]> {
  const { data } = await db
    .from("ad_accounts")
    .select(
      "id, name, platform, currency, timezone, status, last_synced_at, last_error",
    )
    .eq("property_id", propertyId)
    .neq("status", "disconnected")
    .order("connected_at")
    .order("id");
  return data ?? [];
}

/**
 * Hasta ayer, en la hora de la cuenta: el día de hoy está a medio gastar. En la demo, hasta el último
 * día cargado.
 */
export async function loadRanges(
  db: Db,
  account: Account,
  days: number,
  isDemo: boolean,
): Promise<{
  current: Range;
  previous: Range;
  first: string | null;
  last: string | null;
}> {
  const edge = async (ascending: boolean) => {
    const { data } = await db
      .from("ad_insights_daily")
      .select("date")
      .eq("ad_account_id", account.id)
      .order("date", { ascending })
      .limit(1);
    return data?.[0]?.date ?? null;
  };
  const [first, last] = await Promise.all([edge(true), edge(false)]);
  const yesterday = addDays(
    toLocalDateString(new Date(), account.timezone),
    -1,
  );
  const to = isDemo && last && last < yesterday ? last : yesterday;
  return {
    first,
    last,
    current: { from: addDays(to, 1 - days), to },
    previous: { from: addDays(to, 1 - 2 * days), to: addDays(to, -days) },
  };
}

export type Period = {
  leads: LeadFacts[];
  /** Sin `id`, la cuenta entera. */
  metrics: (level?: Level, id?: string) => AdMetrics;
};

const KEY = {
  ad: "ad_id",
  adset: "adset_id",
  campaign: "campaign_id",
} as const;

/** Números de una cuenta en un período, listos para pedir por campaña, conjunto o anuncio. */
export async function loadPeriod(
  db: Db,
  p: {
    propertyId: string;
    account: Account;
    range: Range;
    /** Campañas de esta cuenta, por id de la plataforma. */
    campaigns: ReadonlySet<string>;
    /** Única cuenta de su plataforma: también le tocan las consultas sin campaña conocida. */
    onlyOne: boolean;
    /** Largo del período, para buscar su alcance real. */
    reachDays?: number;
  },
): Promise<Period> {
  const { account, range } = p;
  const days = { p_from: range.from, p_to: range.to };
  const [spend, leads, reach] = await Promise.all([
    fetchAllPages((a, b) =>
      db.rpc("ad_spend", { p_account_id: account.id, ...days }).range(a, b),
    ),
    fetchAllPages((a, b) =>
      db.rpc("ad_leads", { p_property_id: p.propertyId, ...days }).range(a, b),
    ),
    fetchAllPages((a, b) =>
      db
        .from("ad_reach_periods")
        .select("level, external_id, impressions, reach")
        .eq("ad_account_id", account.id)
        .eq("days", p.reachDays ?? 0)
        .eq("until", range.to)
        .order("level")
        .order("external_id")
        .range(a, b),
    ),
  ]);
  const error = spend.error ?? leads.error ?? reach.error;
  if (error) throw error;
  const mine = (leads.data as LeadFacts[]).filter(
    (l) =>
      l.platform === account.platform &&
      (l.campaign_id ? p.campaigns.has(l.campaign_id) : p.onlyOne),
  );
  const currency = account.currency === "USD" ? "USD" : "ARS";
  return {
    leads: mine,
    metrics(level, id) {
      const at = level ?? "campaign";
      const same = (r: { level: string; external_id: string }) =>
        r.level === at && (!level || r.external_id === id);
      return adMetrics(
        total((spend.data as SpendRow[]).filter(same)),
        level ? mine.filter((l) => l[KEY[level]] === id) : mine,
        currency,
        // El alcance no se suma entre campañas: para la cuenta queda el promedio por día.
        level ? reach.data.find(same) : null,
      );
    },
  };
}

/** Las últimas dos semanas de cada anuncio, día por día, para ver si se está gastando. */
export async function loadLastDays(db: Db, accountId: string, to: string) {
  const { data, error } = await fetchAllPages((a, b) =>
    db
      .from("ad_insights_daily")
      .select(
        "external_id, date, frequency, impressions, outbound_clicks, video_3s_views",
      )
      .eq("ad_account_id", accountId)
      .eq("level", "ad")
      .gte("date", addDays(to, -13))
      .lte("date", to)
      .order("external_id")
      .order("date")
      .range(a, b),
  );
  if (error) throw error;
  const byAd = new Map<string, typeof data>();
  for (const r of data)
    byAd.set(r.external_id, [...(byAd.get(r.external_id) ?? []), r]);
  return byAd;
}
