// Google Ads API v26, solo lectura: campañas y grupos por día con GAQL. Campos controlados el
// 16/12/2026 contra los archivos oficiales de Google. Google no informa el alcance en estos reportes:
// la frecuencia queda sin dato. Performance Max no tiene grupos y se ve a nivel campaña.
import { z } from "zod";
import {
  AdsApiError,
  toCents,
  toInt,
  type AdAccountInfo,
  type AdInsight,
  type AdStructure,
} from "../ads-types";
import type { FetchLike } from "../conversion-http";

export type GoogleAdsClient = {
  accessToken: string;
  managerId: string;
  fetch: FetchLike;
};

const Num = z.union([z.string(), z.number()]).optional();
const Metrics = z
  .object({
    costMicros: Num,
    impressions: Num,
    clicks: Num,
    conversions: Num,
    conversionsValue: Num,
  })
  .default({});
const Campaign = z.object({
  id: z.coerce.string(),
  name: z.string(),
  status: z.string().nullish(),
  advertisingChannelType: z.string().nullish(),
});
const Row = z.object({
  customer: z
    .object({
      descriptiveName: z.string().optional(),
      currencyCode: z.string(),
      timeZone: z.string(),
    })
    .optional(),
  campaign: Campaign.optional(),
  adGroup: z
    .object({
      id: z.coerce.string(),
      name: z.string(),
      status: z.string().nullish(),
    })
    .optional(),
  segments: z.object({ date: z.string() }).optional(),
  metrics: Metrics,
});
type Row = z.infer<typeof Row>;
const Batches = z.array(z.object({ results: z.array(Row).default([]) }));
const Failure = z.object({
  error: z.object({ message: z.string().optional() }),
});

async function query(
  c: GoogleAdsClient,
  customerId: string,
  gaql: string,
): Promise<Row[]> {
  let res: Response;
  try {
    res = await c.fetch(
      `https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:searchStream`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${c.accessToken}`,
          "login-customer-id": c.managerId,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: gaql }),
        signal: AbortSignal.timeout(60_000),
      },
    );
  } catch {
    throw new AdsApiError("Google no respondió", "server");
  }
  const body: unknown = await res.json().catch(() => null);
  if (res.ok) return Batches.parse(body).flatMap((b) => b.results);
  // Los errores del stream vienen dentro de una lista.
  const e = Failure.safeParse(Array.isArray(body) ? body[0] : body).data?.error;
  if (res.status === 429)
    throw new AdsApiError(
      "Google pidió esperar: se llegó al límite de consultas",
      "throttled",
    );
  if (res.status >= 500)
    throw new AdsApiError(`Google respondió ${res.status}`, "server");
  if (res.status === 401 || res.status === 403)
    throw new AdsApiError(
      "Full House no tiene permiso sobre esa cuenta de Google Ads",
      "auth",
    );
  throw new AdsApiError(
    e?.message ?? `Google respondió ${res.status}`,
    "request",
  );
}

export async function googleAccount(
  c: GoogleAdsClient,
  customerId: string,
): Promise<AdAccountInfo> {
  const [row] = await query(
    c,
    customerId,
    "SELECT customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1",
  );
  if (!row?.customer)
    throw new AdsApiError("Google no encontró esa cuenta", "request");
  return {
    id: customerId,
    name: row.customer.descriptiveName || "Sin nombre",
    currency: row.customer.currencyCode,
    timezone: row.customer.timeZone,
  };
}

export async function googleStructure(
  c: GoogleAdsClient,
  customerId: string,
): Promise<AdStructure> {
  const campaigns = await query(
    c,
    customerId,
    "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type FROM campaign",
  );
  const groups = await query(
    c,
    customerId,
    "SELECT campaign.id, campaign.name, ad_group.id, ad_group.name, ad_group.status FROM ad_group",
  );
  return {
    campaigns: campaigns.flatMap((r) =>
      r.campaign
        ? [
            {
              id: r.campaign.id,
              name: r.campaign.name,
              objective: r.campaign.advertisingChannelType ?? null,
              status: r.campaign.status ?? null,
            },
          ]
        : [],
    ),
    adsets: groups.flatMap((r) =>
      r.campaign && r.adGroup
        ? [
            {
              id: r.adGroup.id,
              campaignId: r.campaign.id,
              name: r.adGroup.name,
              status: r.adGroup.status ?? null,
              dailyBudgetCents: null,
            },
          ]
        : [],
    ),
    ads: [],
  };
}

export async function googleInsights(
  c: GoogleAdsClient,
  customerId: string,
  range: { from: string; to: string },
): Promise<AdInsight[]> {
  const fields =
    "segments.date, metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value";
  const where = `WHERE segments.date BETWEEN '${range.from}' AND '${range.to}'`;
  const out: AdInsight[] = [];
  for (const level of ["campaign", "adset"] as const) {
    const rows = await query(
      c,
      customerId,
      level === "campaign"
        ? `SELECT campaign.id, campaign.name, ${fields} FROM campaign ${where}`
        : `SELECT ad_group.id, ad_group.name, ${fields} FROM ad_group ${where}`,
    );
    for (const r of rows) {
      const id = level === "campaign" ? r.campaign?.id : r.adGroup?.id;
      if (!id || !r.segments) continue;
      const m = r.metrics;
      out.push({
        level,
        externalId: id,
        date: r.segments.date,
        // Millonésimas a centavos.
        spendCents: Math.round(Number(m.costMicros ?? 0) / 10_000),
        impressions: toInt(m.impressions),
        reach: 0,
        frequency: 0,
        clicks: toInt(m.clicks),
        outboundClicks: toInt(m.clicks),
        video3s: 0,
        thruplays: 0,
        conversations: 0,
        conversions: toInt(m.conversions),
        conversionValueCents: toCents(m.conversionsValue),
        raw: null,
      });
    }
  }
  return out;
}
