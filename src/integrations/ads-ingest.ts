// Bajada de pauta: estructura, números por día y alcance por período de cada cuenta conectada. Se puede
// repetir: pisa lo mismo con el dato más nuevo. Los datos de demostración no se tocan nunca.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/domain/booking/stay";
import { toLocalDateString } from "@/lib/dates";
import type { Database, Json } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import {
  AdsApiError,
  type AdInsight,
  type AdReach,
  type AdStructure,
} from "./ads-types";
import type { FetchLike } from "./conversion-http";
import { googleAccess, readSecret } from "./conversions";
import {
  googleInsights,
  googleStructure,
  type GoogleAdsClient,
} from "./google-ads/reports";
import {
  metaInsights,
  metaReach,
  metaStructure,
  type MetaAdsClient,
} from "./meta/ads";

type Db = SupabaseClient<Database>;
type Tables = Database["public"]["Tables"];

/** Lectura de pauta: sale a internet solo con el modo en "live". */
export const adsMode = (p: "meta" | "google"): "live" | "mock" =>
  (p === "meta" ? process.env.META_ADS_MODE : process.env.GOOGLE_ADS_MODE) ===
  "live"
    ? "live"
    : "mock";

/** Las plataformas corrigen números viejos: cada día se vuelven a bajar los últimos 7. */
const REFRESH_DAYS = 7;
const FIRST_DAYS = 90;
export const PERIODS = [7, 30, 90] as const;

/** Token de Full House (usuario del sistema) o, si el alojamiento cargó uno propio, ese. */
export async function metaAdsClient(
  db: Db,
  tokenSecretId: string | null,
  doFetch: FetchLike = (u, i) => fetch(u, i),
): Promise<MetaAdsClient | null> {
  const token =
    (await readSecret(db, tokenSecretId)) || process.env.META_SYSTEM_USER_TOKEN;
  return token ? { token, fetch: doFetch } : null;
}

export async function googleAdsClient(
  db: Db,
  doFetch: FetchLike = (u, i) => fetch(u, i),
): Promise<GoogleAdsClient> {
  const access = await googleAccess(db, doFetch);
  if (typeof access === "string") throw new AdsApiError(access, "auth");
  return { ...access, fetch: doFetch };
}

async function upsert<T extends object>(
  rows: T[],
  write: (chunk: T[]) => PromiseLike<{ error: { message: string } | null }>,
) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await write(rows.slice(i, i + 500));
    if (error) throw new Error(`pauta: ${error.message}`);
  }
}

async function ids(
  rows: PromiseLike<{ data: { id: string; external_id: string }[] | null }>,
) {
  return new Map(((await rows).data ?? []).map((r) => [r.external_id, r.id]));
}

type Account = Pick<
  Tables["ad_accounts"]["Row"],
  | "id"
  | "org_id"
  | "property_id"
  | "platform"
  | "external_id"
  | "timezone"
  | "token_secret_id"
  | "last_synced_at"
>;

async function saveStructure(db: Db, a: Account, s: AdStructure) {
  const campaignIds = new Map<string, string>();
  const adsetIds = new Map<string, string>();
  for (let i = 0; i < s.campaigns.length; i += 500)
    for (const [k, v] of await ids(
      db
        .from("ad_campaigns")
        .upsert(
          s.campaigns.slice(i, i + 500).map((c) => ({
            org_id: a.org_id,
            ad_account_id: a.id,
            platform: a.platform,
            external_id: c.id,
            name: c.name,
            objective: c.objective,
            status: c.status,
          })),
          { onConflict: "platform,external_id" },
        )
        .select("id, external_id"),
    ))
      campaignIds.set(k, v);
  const adsets = s.adsets.filter((x) => campaignIds.has(x.campaignId));
  for (let i = 0; i < adsets.length; i += 500)
    for (const [k, v] of await ids(
      db
        .from("ad_sets")
        .upsert(
          adsets.slice(i, i + 500).map((x) => ({
            org_id: a.org_id,
            campaign_id: campaignIds.get(x.campaignId)!,
            external_id: x.id,
            name: x.name,
            status: x.status,
            daily_budget_cents: x.dailyBudgetCents,
          })),
          { onConflict: "campaign_id,external_id" },
        )
        .select("id, external_id"),
    ))
      adsetIds.set(k, v);
  await upsert(
    s.ads
      .filter((x) => adsetIds.has(x.adsetId))
      .map((x) => ({
        org_id: a.org_id,
        ad_set_id: adsetIds.get(x.adsetId)!,
        external_id: x.id,
        name: x.name,
        status: x.status,
        preview_url: x.previewUrl,
      })),
    (chunk) =>
      db.from("ads").upsert(chunk, { onConflict: "ad_set_id,external_id" }),
  );
}

async function saveInsights(db: Db, a: Account, rows: AdInsight[]) {
  await upsert(
    rows.map((r) => ({
      org_id: a.org_id,
      ad_account_id: a.id,
      platform: a.platform,
      level: r.level,
      external_id: r.externalId,
      date: r.date,
      spend_cents: r.spendCents,
      impressions: r.impressions,
      reach: r.reach,
      frequency: r.frequency,
      clicks: r.clicks,
      outbound_clicks: r.outboundClicks,
      video_3s_views: r.video3s,
      video_thruplays: r.thruplays,
      conversations_started: r.conversations,
      platform_conversions: r.conversions,
      platform_conversion_value_cents: r.conversionValueCents,
      raw: r.raw as Json,
    })),
    (chunk) =>
      db
        .from("ad_insights_daily")
        .upsert(chunk, { onConflict: "platform,level,external_id,date" }),
  );
}

async function saveReach(
  db: Db,
  a: Account,
  days: number,
  until: string,
  rows: AdReach[],
) {
  await upsert(
    rows.map((r) => ({
      org_id: a.org_id,
      ad_account_id: a.id,
      platform: a.platform,
      level: r.level,
      external_id: r.externalId,
      days,
      until,
      impressions: r.impressions,
      reach: r.reach,
    })),
    (chunk) =>
      db
        .from("ad_reach_periods")
        .upsert(chunk, { onConflict: "platform,level,external_id,days" }),
  );
}

/** De a 30 días: en la primera bajada, medio año de una cuenta grande no entra en un pedido. */
export function chunks(from: string, to: string) {
  const out: { from: string; to: string }[] = [];
  for (let start = from; start <= to; start = addDays(start, 30)) {
    const end = addDays(start, 29);
    out.push({ from: start, to: end < to ? end : to });
  }
  return out;
}

async function download(
  db: Db,
  a: Account,
  doFetch: FetchLike | undefined,
  now: Date,
) {
  // "Ayer" es el de la cuenta publicitaria, no el nuestro: así coincide con su administrador.
  const until = addDays(toLocalDateString(now, a.timezone), -1);
  const from = addDays(
    until,
    -(a.last_synced_at ? REFRESH_DAYS : FIRST_DAYS * 2 - 1),
  );

  if (a.platform === "meta") {
    const client = await metaAdsClient(db, a.token_secret_id, doFetch);
    if (!client) throw new AdsApiError("Falta el token de Meta", "auth");
    await saveStructure(db, a, await metaStructure(client, a.external_id));
    for (const range of chunks(from, until))
      await saveInsights(
        db,
        a,
        await metaInsights(client, a.external_id, range),
      );
    for (const days of PERIODS)
      await saveReach(
        db,
        a,
        days,
        until,
        await metaReach(client, a.external_id, {
          from: addDays(until, 1 - days),
          to: until,
        }),
      );
    return;
  }
  const client = await googleAdsClient(db, doFetch);
  await saveStructure(db, a, await googleStructure(client, a.external_id));
  for (const range of chunks(from, until))
    await saveInsights(
      db,
      a,
      await googleInsights(client, a.external_id, range),
    );
}

export type IngestResult = {
  accountId: string;
  propertyId: string | null;
  platform: string;
  status: "done" | "simulated" | "failed";
  error?: string;
  /** Se arregla solo: no hace falta que nadie haga nada. */
  retryable?: boolean;
};

/** Baja todas las cuentas activas, o las de un alojamiento. Si una falla, las demás siguen. */
export async function ingestAds(
  raw: Db,
  opts: {
    propertyId?: string;
    onlyFailed?: boolean;
    fetch?: FetchLike;
    now?: Date;
  } = {},
): Promise<IngestResult[]> {
  const db = strictReads(raw);
  const now = opts.now ?? new Date();
  let q = db
    .from("ad_accounts")
    .select(
      "id, org_id, property_id, platform, external_id, timezone, token_secret_id, last_synced_at, properties!inner(is_demo)",
    )
    .in("status", opts.onlyFailed ? ["error"] : ["active", "error"])
    .order("id");
  if (opts.propertyId) q = q.eq("property_id", opts.propertyId);
  const { data } = await q;
  const results: IngestResult[] = [];
  for (const a of data ?? []) {
    const base = {
      accountId: a.id,
      propertyId: a.property_id,
      platform: a.platform,
    };
    // TikTok todavía no tiene conector: falta su app aprobada.
    if (
      a.properties.is_demo ||
      a.platform === "tiktok" ||
      adsMode(a.platform) === "mock"
    ) {
      results.push({ ...base, status: "simulated" });
      continue;
    }
    try {
      await download(db, a, opts.fetch, now);
      const { error } = await db
        .from("ad_accounts")
        .update({
          status: "active",
          last_error: null,
          last_synced_at: now.toISOString(),
        })
        .eq("id", a.id);
      if (error) throw new Error(`pauta: ${error.message}`);
      results.push({ ...base, status: "done" });
    } catch (err) {
      const known = err instanceof AdsApiError;
      const message = known ? err.message : "No se pudo bajar la pauta";
      const retryable =
        !known || err.kind === "throttled" || err.kind === "server";
      await db
        .from("ad_accounts")
        .update({ status: "error", last_error: message })
        .eq("id", a.id);
      results.push({
        ...base,
        status: "failed",
        retryable,
        error: known
          ? message
          : String(err instanceof Error ? err.message : err),
      });
    }
  }
  return results;
}
