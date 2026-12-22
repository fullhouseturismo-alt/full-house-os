// Rendimiento por anuncio de un alojamiento, del último año: gasto de la plataforma y consultas y señas
// propias. Sirve para la biblioteca (cada pieza con lo suyo) y para elegir ejemplos de un brief.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/domain/booking/stay";
import {
  adMetrics,
  NO_SPEND,
  type LeadFacts,
  type SpendFacts,
} from "@/domain/metrics/ads";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import type { AdRow } from "./library";

type Db = SupabaseClient<Database>;
const YEAR = 365;

async function all<T>(
  page: Parameters<typeof fetchAllPages<T>>[0],
): Promise<T[]> {
  const { data, error } = await fetchAllPages(page);
  if (error) throw error;
  return data;
}

type AdSpend = SpendFacts & { level: string; external_id: string };

export async function loadAdRows(
  db: Db,
  propertyId: string,
  today: string,
): Promise<{ rows: AdRow[]; currency: "ARS" | "USD" }> {
  const range = { p_from: addDays(today, -YEAR), p_to: today };
  const [accounts, ads, leads] = await Promise.all([
    all((a, b) =>
      db
        .from("ad_accounts")
        .select("id, currency")
        .eq("property_id", propertyId)
        .order("connected_at")
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db
        .from("ads")
        .select(
          "external_id, name, creative_id, ad_sets!inner(external_id, ad_campaigns!inner(ad_account_id, ad_accounts!inner(property_id)))",
        )
        .eq("ad_sets.ad_campaigns.ad_accounts.property_id", propertyId)
        .order("id")
        .range(a, b),
    ),
    all((a, b) =>
      db.rpc("ad_leads", { p_property_id: propertyId, ...range }).range(a, b),
    ),
  ]);
  const spend = new Map<string, SpendFacts>();
  for (const a of accounts)
    for (const s of (await all((x, y) =>
      db.rpc("ad_spend", { p_account_id: a.id, ...range }).range(x, y),
    )) as AdSpend[])
      if (s.level === "ad")
        spend.set(
          s.external_id,
          Object.fromEntries(
            (Object.keys(NO_SPEND) as (keyof SpendFacts)[]).map((k) => [
              k,
              Number(s[k]),
            ]),
          ) as SpendFacts,
        );
  const byAd = Map.groupBy(leads as LeadFacts[], (l) => l.ad_id);
  const currencyOf = new Map(accounts.map((a) => [a.id, a.currency]));
  return {
    currency: accounts[0]?.currency === "USD" ? "USD" : "ARS",
    rows: ads.map((a) => ({
      adId: a.external_id,
      adsetId: a.ad_sets.external_id,
      creativeId: a.creative_id,
      name: a.name,
      metrics: adMetrics(
        spend.get(a.external_id) ?? NO_SPEND,
        byAd.get(a.external_id) ?? [],
        currencyOf.get(a.ad_sets.ad_campaigns.ad_account_id) === "USD"
          ? "USD"
          : "ARS",
      ),
    })),
  };
}
