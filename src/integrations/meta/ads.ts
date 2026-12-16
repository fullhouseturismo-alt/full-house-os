// Marketing API de Meta, solo lectura: cuentas, estructura y números por día. Los nombres de campos se
// controlaron el 16/12/2026 contra el SDK oficial (v27.0). El token va en el encabezado, nunca en la URL.
import { z } from "zod";
import {
  AdsApiError,
  toCents,
  toInt,
  type AdAccountInfo,
  type AdInsight,
  type AdLevel,
  type AdReach,
  type AdStructure,
} from "../ads-types";
import type { FetchLike } from "../conversion-http";

export type MetaAdsClient = {
  token: string;
  fetch: FetchLike;
  sleep?: (ms: number) => Promise<void>;
};

const LEVELS: AdLevel[] = ["ad", "adset", "campaign"];
const version = () => process.env.META_GRAPH_VERSION || "v25.0";
const MAX_PAGES = 500;
/** Con la cuota usada arriba de este porcentaje, se espera antes del próximo pedido. */
const SLOW_AT = 75;
const THROTTLE = new Set([4, 17, 32, 613, 80000, 80003, 80004]);

const Page = z.object({
  data: z.array(z.unknown()),
  paging: z
    .object({
      cursors: z.object({ after: z.string().optional() }).optional(),
      next: z.string().optional(),
    })
    .optional(),
});
const Failure = z.object({
  error: z.object({
    message: z.string().optional(),
    code: z.number().optional(),
    is_transient: z.boolean().optional(),
  }),
});

/** El porcentaje de cuota más alto que informa Meta en sus encabezados. */
export function usagePct(headers: Headers): number {
  let max = 0;
  const walk = (v: unknown, key = "") => {
    if (typeof v === "number") {
      if (/(util_pct|call_count|total_cputime|total_time)$/.test(key))
        max = Math.max(max, v);
    } else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  for (const h of ["x-fb-ads-insights-throttle", "x-business-use-case-usage"])
    try {
      walk(JSON.parse(headers.get(h) ?? "null"));
    } catch {
      // Encabezado con otro formato: se sigue sin frenar.
    }
  return max;
}

export function metaError(status: number, body: unknown): AdsApiError {
  const e = Failure.safeParse(body).data?.error;
  const code = e?.code ?? 0;
  if (status === 429 || THROTTLE.has(code))
    return new AdsApiError(
      "Meta pidió esperar: se llegó al límite de consultas",
      "throttled",
    );
  if (code === 190)
    return new AdsApiError("El token de Meta no sirve o venció", "auth");
  if (code === 10 || (code >= 200 && code < 300))
    return new AdsApiError(
      "Falta permiso sobre esa cuenta publicitaria de Meta",
      "auth",
    );
  if (status >= 500 || e?.is_transient)
    return new AdsApiError(`Meta respondió ${status}`, "server");
  return new AdsApiError(e?.message ?? `Meta respondió ${status}`, "request");
}

export async function metaRequest(
  c: MetaAdsClient,
  path: string,
  init: {
    query?: Record<string, string>;
    method?: string;
    body?: unknown;
  } = {},
): Promise<{ body: unknown; headers: Headers }> {
  let res: Response;
  try {
    res = await c.fetch(
      `https://graph.facebook.com/${version()}/${path}${init.query ? `?${new URLSearchParams(init.query)}` : ""}`,
      {
        method: init.method ?? "GET",
        headers: {
          Authorization: `Bearer ${c.token}`,
          ...(init.body !== undefined && {
            "Content-Type": "application/json",
          }),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(60_000),
      },
    );
  } catch {
    throw new AdsApiError("Meta no respondió", "server");
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw metaError(res.status, body);
  return { body, headers: res.headers };
}

async function list<T>(
  c: MetaAdsClient,
  path: string,
  query: Record<string, string>,
  item: z.ZodType<T>,
): Promise<T[]> {
  const sleep = c.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const out: T[] = [];
  let after: string | undefined;
  for (let i = 0; i < MAX_PAGES; i++) {
    const { body, headers } = await metaRequest(c, path, {
      query: { limit: "200", ...query, ...(after && { after }) },
    });
    const page = Page.parse(body);
    for (const x of page.data) out.push(item.parse(x));
    // La dirección `next` trae el token adentro: se arma de nuevo con el cursor.
    after = page.paging?.next ? page.paging.cursors?.after : undefined;
    if (usagePct(headers) >= SLOW_AT) await sleep(5_000);
    if (!after) return out;
  }
  throw new AdsApiError("Meta devolvió demasiadas páginas", "request");
}

const Account = z.object({
  id: z.string(),
  name: z.string().catch("Sin nombre"),
  currency: z.string(),
  timezone_name: z.string(),
});

/** Cuentas que puede leer el usuario del sistema de Full House. */
export async function listMetaAccounts(
  c: MetaAdsClient,
): Promise<AdAccountInfo[]> {
  const rows = await list(
    c,
    "me/adaccounts",
    { fields: "id,name,currency,timezone_name" },
    Account,
  );
  return rows.map((a) => ({
    id: a.id,
    name: a.name,
    currency: a.currency,
    timezone: a.timezone_name,
  }));
}

const Campaign = z.object({
  id: z.string(),
  name: z.string(),
  objective: z.string().nullish(),
  effective_status: z.string().nullish(),
});
const AdSet = z.object({
  id: z.string(),
  campaign_id: z.string(),
  name: z.string(),
  effective_status: z.string().nullish(),
  daily_budget: z.string().nullish(),
});
const Ad = z.object({
  id: z.string(),
  adset_id: z.string(),
  name: z.string(),
  effective_status: z.string().nullish(),
  preview_shareable_link: z.string().nullish(),
});

export async function metaStructure(
  c: MetaAdsClient,
  accountId: string,
): Promise<AdStructure> {
  const campaigns = await list(
    c,
    `${accountId}/campaigns`,
    { fields: "id,name,objective,effective_status" },
    Campaign,
  );
  const adsets = await list(
    c,
    `${accountId}/adsets`,
    { fields: "id,campaign_id,name,effective_status,daily_budget" },
    AdSet,
  );
  const ads = await list(
    c,
    `${accountId}/ads`,
    { fields: "id,adset_id,name,effective_status,preview_shareable_link" },
    Ad,
  );
  return {
    campaigns: campaigns.map((x) => ({
      id: x.id,
      name: x.name,
      objective: x.objective ?? null,
      status: x.effective_status ?? null,
    })),
    adsets: adsets.map((x) => ({
      id: x.id,
      campaignId: x.campaign_id,
      name: x.name,
      status: x.effective_status ?? null,
      // Meta ya lo informa en centavos. "0" es presupuesto a nivel campaña.
      dailyBudgetCents: toInt(x.daily_budget) || null,
    })),
    ads: ads.map((x) => ({
      id: x.id,
      adsetId: x.adset_id,
      name: x.name,
      status: x.effective_status ?? null,
      previewUrl: x.preview_shareable_link ?? null,
    })),
  };
}

const Actions = z
  .array(z.object({ action_type: z.string(), value: z.coerce.number() }))
  .catch([])
  .default([]);
const Insight = z.object({
  campaign_id: z.string(),
  adset_id: z.string().optional(),
  ad_id: z.string().optional(),
  date_start: z.string(),
  spend: z.string().default("0"),
  impressions: z.string().default("0"),
  reach: z.string().default("0"),
  frequency: z.string().default("0"),
  clicks: z.string().default("0"),
  outbound_clicks: Actions,
  video_thruplay_watched_actions: Actions,
  actions: Actions,
  action_values: Actions,
});
type Insight = z.infer<typeof Insight>;

/** El primer tipo que venga: Meta informa la misma acción con varios nombres y sumarlos la duplicaría. */
const first = (list: Insight["actions"], ...types: string[]) => {
  for (const t of types) {
    const hit = list.find((a) => a.action_type === t);
    if (hit) return hit.value;
  }
  return 0;
};
const PURCHASE = [
  "omni_purchase",
  "purchase",
  "offsite_conversion.fb_pixel_purchase",
];
const idOf = (level: AdLevel, r: Insight) =>
  (level === "ad" ? r.ad_id : level === "adset" ? r.adset_id : r.campaign_id)!;
const ids = (level: AdLevel) =>
  level === "ad"
    ? "campaign_id,adset_id,ad_id"
    : level === "adset"
      ? "campaign_id,adset_id"
      : "campaign_id";

/** Números por día en los tres niveles (el alcance no se puede sumar de un nivel a otro). */
export async function metaInsights(
  c: MetaAdsClient,
  accountId: string,
  range: { from: string; to: string },
): Promise<AdInsight[]> {
  const out: AdInsight[] = [];
  for (const level of LEVELS) {
    const rows = await list(
      c,
      `${accountId}/insights`,
      {
        level,
        time_increment: "1",
        time_range: JSON.stringify({ since: range.from, until: range.to }),
        fields: `${ids(level)},spend,impressions,reach,frequency,clicks,outbound_clicks,video_thruplay_watched_actions,actions,action_values`,
      },
      Insight,
    );
    for (const r of rows)
      out.push({
        level,
        externalId: idOf(level, r),
        date: r.date_start,
        spendCents: toCents(r.spend),
        impressions: toInt(r.impressions),
        reach: toInt(r.reach),
        frequency: Number(r.frequency) || 0,
        clicks: toInt(r.clicks),
        outboundClicks: first(r.outbound_clicks, "outbound_click"),
        // `video_view` es la reproducción de 3 segundos.
        video3s: first(r.actions, "video_view"),
        thruplays: first(r.video_thruplay_watched_actions, "video_view"),
        conversations: first(
          r.actions,
          "onsite_conversion.messaging_conversation_started_7d",
        ),
        conversions: first(r.actions, ...PURCHASE),
        conversionValueCents: toCents(first(r.action_values, ...PURCHASE)),
        raw: level === "ad" ? { actions: r.actions } : null,
      });
  }
  return out;
}

const Reach = Insight.pick({
  campaign_id: true,
  adset_id: true,
  ad_id: true,
  impressions: true,
  reach: true,
});

/** Alcance de todo el período: cada persona cuenta una sola vez. De acá sale la frecuencia real. */
export async function metaReach(
  c: MetaAdsClient,
  accountId: string,
  range: { from: string; to: string },
): Promise<AdReach[]> {
  const out: AdReach[] = [];
  for (const level of LEVELS) {
    const rows = await list(
      c,
      `${accountId}/insights`,
      {
        level,
        time_range: JSON.stringify({ since: range.from, until: range.to }),
        fields: `${ids(level)},impressions,reach`,
      },
      Reach,
    );
    for (const r of rows)
      out.push({
        level,
        externalId: idOf(level, r as Insight),
        impressions: toInt(r.impressions),
        reach: toInt(r.reach),
      });
  }
  return out;
}
