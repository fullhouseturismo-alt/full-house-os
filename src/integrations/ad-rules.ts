// Corre las reglas de pauta de un alojamiento: lee los números hasta ayer, ve qué anuncios o conjuntos
// cumplen cada regla y lo anota. En modo prueba nunca toca la cuenta. Con la regla activa actúa solo si
// la conexión con Meta está encendida y los números están frescos.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ACTIONS,
  check,
  Condition,
  limitOf,
  METRICS,
  nextBudget,
  ScaleParams,
  Scope,
  targetsFrom,
  type Action,
} from "@/domain/ad-rules/rules";
import { addDays } from "@/domain/booking/stay";
import {
  adMetrics,
  lowest,
  NO_SPEND,
  type AdMetrics,
  type LeadFacts,
  type SpendFacts,
} from "@/domain/metrics/ads";
import { toLocalDateString } from "@/lib/dates";
import type { Database, Json } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import { strictReads } from "@/lib/supabase/strict-reads";
import { adsMode, metaAdsClient } from "./ads-ingest";
import { AdsApiError } from "./ads-types";
import type { FetchLike } from "./conversion-http";
import { setAdsetBudget, setAdStatus } from "./meta/publish";

type Db = SupabaseClient<Database>;
type Confidence = Database["public"]["Enums"]["confidence"];
const HOUR = 3_600_000;
/** Dos corridas pegadas (la de cada hora y el botón) cambiarían dos veces el mismo presupuesto. */
const GAP_MS = 60_000;
/** Con números de hace más de estos días, una regla activa no actúa. */
const FRESH_DAYS = 2;
const ON = new Set(["ACTIVE", "ENABLED"]);

async function all<T>(
  page: Parameters<typeof fetchAllPages<T>>[0],
): Promise<T[]> {
  const { data, error } = await fetchAllPages(page);
  if (error) throw error;
  return data;
}

type Target = {
  level: "ad" | "adset";
  /** Fila propia, para reflejar el cambio sin esperar a la bajada de la mañana. */
  rowId: string;
  externalId: string;
  name: string;
  campaignId: string;
  budget: number | null;
};

async function loadAccount(
  db: Db,
  a: { id: string; platform: string; currency: string; timezone: string },
  propertyId: string,
  now: Date,
  isDemo: boolean,
) {
  const [{ data: newest }, sets] = await Promise.all([
    db
      .from("ad_insights_daily")
      .select("date")
      .eq("ad_account_id", a.id)
      .order("date", { ascending: false })
      .limit(1),
    all((x, y) =>
      db
        .from("ad_sets")
        .select(
          "id, external_id, name, status, daily_budget_cents, ad_campaigns!inner(external_id, status, ad_account_id), ads(id, external_id, name, status)",
        )
        .eq("ad_campaigns.ad_account_id", a.id)
        .order("id")
        .range(x, y),
    ),
  ]);
  const last = newest?.[0]?.date ?? null;
  const yesterday = addDays(toLocalDateString(now, a.timezone), -1);
  const to = isDemo && last && last < yesterday ? last : yesterday;
  const targets: Target[] = sets
    .filter(
      (s) => ON.has(s.status ?? "") && ON.has(s.ad_campaigns.status ?? ""),
    )
    .flatMap((s) => [
      {
        level: "adset" as const,
        rowId: s.id,
        externalId: s.external_id,
        name: s.name,
        campaignId: s.ad_campaigns.external_id,
        budget: s.daily_budget_cents,
      },
      ...s.ads
        .filter((x) => ON.has(x.status ?? ""))
        .map((x) => ({
          level: "ad" as const,
          rowId: x.id,
          externalId: x.external_id,
          name: x.name,
          campaignId: s.ad_campaigns.external_id,
          budget: null,
        })),
    ]);
  const cache = new Map<
    string,
    Promise<(t: Target) => { metrics: AdMetrics; confidence: Confidence }>
  >();
  const currency = a.currency === "USD" ? ("USD" as const) : ("ARS" as const);
  /** Números de cualquier anuncio o conjunto entre dos fechas. Cada período se lee una sola vez. */
  const period = (from: string, until: string, days: number) => {
    const key = `${from}|${until}`;
    const load = async () => {
      const range = { p_from: from, p_to: until };
      const [spend, leads, reach] = await Promise.all([
        all((x, y) =>
          db.rpc("ad_spend", { p_account_id: a.id, ...range }).range(x, y),
        ),
        all((x, y) =>
          db
            .rpc("ad_leads", { p_property_id: propertyId, ...range })
            .range(x, y),
        ),
        all((x, y) =>
          db
            .from("ad_reach_periods")
            .select("level, external_id, impressions, reach")
            .eq("ad_account_id", a.id)
            .eq("days", days)
            .eq("until", until)
            .order("level")
            .order("external_id")
            .range(x, y),
        ),
      ]);
      return (t: Target) => {
        const same = (r: { level: string; external_id: string }) =>
          r.level === t.level && r.external_id === t.externalId;
        const s = spend.find(same);
        const mine = (leads as LeadFacts[]).filter(
          (l) =>
            l.platform === a.platform &&
            (t.level === "ad" ? l.ad_id : l.adset_id) === t.externalId,
        );
        const metrics = adMetrics(
          s
            ? (Object.fromEntries(
                Object.keys(NO_SPEND).map((k) => [
                  k,
                  Number(s[k as keyof SpendFacts]),
                ]),
              ) as SpendFacts)
            : NO_SPEND,
          mine,
          currency,
          reach.find(same),
        );
        return {
          metrics,
          confidence: lowest(mine.map((l) => l.origin_confidence)),
        };
      };
    };
    if (!cache.has(key)) cache.set(key, load());
    return cache.get(key)!;
  };
  return { targets, period, to, last, yesterday, currency };
}

export type RuleSummary = {
  ruleId: string;
  looked: number;
  matched: number;
  /** Cumplen, pero ya se actuó hace poco: se espera. */
  cooling: number;
  acted: number;
  note: string | null;
};

const BLOCKED = {
  target: "Falta cargar el objetivo de costo.",
  bad: "La regla quedó incompleta: editala.",
  stale: "Los números de la cuenta están viejos: no se actuó.",
  off: "La conexión con Meta está en modo simulado: no se tocó la cuenta.",
  busy: "Se revisó hace menos de un minuto.",
  empty: "No hay anuncios activos para mirar.",
} as const;

export async function evaluateAdRules(
  raw: Db,
  propertyId: string,
  opts: { ruleId?: string; now?: Date; fetch?: FetchLike } = {},
): Promise<RuleSummary[]> {
  const db = strictReads(raw);
  const now = opts.now ?? new Date();
  const [{ data: p }, { data: rules }, { data: accounts }] = await Promise.all([
    db
      .from("properties")
      .select("id, org_id, settings, is_demo")
      .eq("id", propertyId)
      .single(),
    (() => {
      const q = db
        .from("automation_rules")
        .select("*")
        .eq("property_id", propertyId)
        .eq("active", true)
        .order("created_at")
        .limit(100);
      return opts.ruleId ? q.eq("id", opts.ruleId) : q;
    })(),
    db
      .from("ad_accounts")
      .select(
        "id, platform, external_id, currency, timezone, token_secret_id, status",
      )
      .eq("property_id", propertyId)
      .eq("platform", "meta")
      .neq("status", "disconnected")
      .order("id"),
  ]);
  if (!p || !rules?.length) return [];
  const targets = targetsFrom(p.settings);
  const connected = !p.is_demo && adsMode("meta") === "live";
  const loaded = await Promise.all(
    (accounts ?? []).map(async (a) => ({
      a,
      ...(await loadAccount(db, a, p.id, now, p.is_demo)),
    })),
  );
  const out: RuleSummary[] = [];

  for (const r of rules) {
    const sum: RuleSummary = {
      ruleId: r.id,
      looked: 0,
      matched: 0,
      cooling: 0,
      acted: 0,
      note: null,
    };
    // Se reserva la regla antes de leer: la segunda corrida se va sin hacer nada.
    const { data: mine, error: noClaim } = await raw
      .from("automation_rules")
      .update({ last_run_at: now.toISOString() })
      .eq("id", r.id)
      .or(
        `last_run_at.is.null,last_run_at.lt.${new Date(now.getTime() - GAP_MS).toISOString()}`,
      )
      .select("id");
    if (noClaim) throw new Error(`reglas: ${noClaim.message}`);
    if (!mine.length) {
      out.push({ ...sum, note: BLOCKED.busy });
      continue;
    }
    const c = Condition.safeParse(r.condition).data;
    const scope = Scope.safeParse(r.scope).data;
    const action = r.action as Action;
    const params = ScaleParams.safeParse(r.action_params).data ?? null;
    const limit = c ? limitOf(c, targets) : null;
    if (
      !c ||
      !scope ||
      !(action in ACTIONS) ||
      (action === "scale_budget" && !params)
    )
      sum.note = BLOCKED.bad;
    else if (limit === null) sum.note = BLOCKED.target;
    else {
      // Lo anotado en modo prueba no frena a la regla cuando recién se activa.
      const since = Math.max(
        now.getTime() - r.cooldown_hours * HOUR,
        r.mode === "live" && r.live_at ? Date.parse(r.live_at) : 0,
      );
      const { data: recent } = await db
        .from("rule_runs")
        .select("target_external_id")
        .eq("rule_id", r.id)
        .eq("matched", true)
        // Si Meta falló, se reintenta en la próxima vuelta.
        .neq("action_taken", "failed")
        .gte("evaluated_at", new Date(since).toISOString())
        .limit(1000);
      const resting = new Set(recent!.map((x) => x.target_external_id));
      for (const acc of loaded) {
        const list = acc.targets.filter(
          (t) =>
            t.level === scope.level &&
            (!scope.campaign_id || t.campaignId === scope.campaign_id),
        );
        const ranges = c.every_day
          ? Array.from({ length: c.days }, (_, i) => {
              const d = addDays(acc.to, -i);
              return [d, d, 1] as const;
            })
          : [[addDays(acc.to, 1 - c.days), acc.to, c.days] as const];
        const read = await Promise.all(
          ranges.map(([from, until, days]) => acc.period(from, until, days)),
        );
        for (const t of list) {
          sum.looked++;
          const facts = read.map((f) => f(t));
          const hit = check(
            c,
            limit,
            facts.map((f) => f.metrics),
          );
          if (!hit.matched) continue;
          sum.matched++;
          if (resting.has(t.externalId)) {
            sum.cooling++;
            continue;
          }
          const budget =
            action === "scale_budget" ? nextBudget(t.budget, params!) : null;
          let blocked = budget && "blocked" in budget ? budget.blocked : null;
          let dry = r.mode !== "live";
          let failed = false;
          if (!dry && !blocked && action !== "alert") {
            const stale =
              !acc.last || acc.last < addDays(acc.yesterday, 1 - FRESH_DAYS);
            if (!connected || stale) {
              // Activa pero sin poder actuar: se anota como prueba, para no decir que hizo algo.
              dry = true;
              sum.note = connected ? BLOCKED.stale : BLOCKED.off;
            } else {
              try {
                const client = await metaAdsClient(
                  raw,
                  acc.a.token_secret_id,
                  opts.fetch,
                );
                if (!client)
                  throw new AdsApiError("Falta el token de Meta", "auth");
                if (action === "pause")
                  await setAdStatus(client, t.externalId, "PAUSED");
                else if (budget && "cents" in budget)
                  await setAdsetBudget(client, t.externalId, budget.cents);
                const saved =
                  action === "pause"
                    ? await raw
                        .from("ads")
                        .update({ status: "PAUSED" })
                        .eq("id", t.rowId)
                    : await raw
                        .from("ad_sets")
                        .update({
                          daily_budget_cents:
                            budget && "cents" in budget ? budget.cents : null,
                        })
                        .eq("id", t.rowId);
                if (saved.error) throw new Error(saved.error.message);
                sum.acted++;
              } catch (err) {
                failed = true;
                blocked =
                  err instanceof AdsApiError
                    ? err.message
                    : "no se pudo hacer el cambio";
              }
            }
          } else if (!dry && action === "alert") sum.acted++;
          const taken = failed ? "failed" : blocked ? "blocked" : action;
          const { error } = await raw.from("rule_runs").insert({
            org_id: r.org_id,
            rule_id: r.id,
            target_external_id: t.externalId,
            target_name: t.name,
            target_level: t.level,
            evaluated_at: now.toISOString(),
            matched: true,
            action_taken: taken,
            dry_run: dry,
            details: {
              metric: c.metric,
              value: hit.value,
              limit,
              currency: acc.currency,
              money: METRICS[c.metric].kind === "money",
              from: ranges.at(-1)![0],
              to: acc.to,
              confidence: ["spend", "cpl_cents", "frequency"].includes(c.metric)
                ? "verified"
                : lowest(facts.map((f) => f.confidence)),
              budget_from: action === "scale_budget" ? t.budget : null,
              budget_to: budget && "cents" in budget ? budget.cents : null,
              blocked,
            } as NonNullable<Json>,
          });
          if (error) throw new Error(`reglas: ${error.message}`);
        }
      }
      if (!sum.looked) sum.note = BLOCKED.empty;
    }
    const { error: noLog } = await raw.from("rule_runs").insert({
      org_id: r.org_id,
      rule_id: r.id,
      evaluated_at: now.toISOString(),
      matched: false,
      dry_run: r.mode !== "live",
      details: { ...sum } as NonNullable<Json>,
    });
    if (noLog) throw new Error(`reglas: ${noLog.message}`);
    const { error } = await raw
      .from("automation_rules")
      .update({
        last_run: { ...sum } as NonNullable<Json>,
      })
      .eq("id", r.id);
    if (error) throw new Error(`reglas: ${error.message}`);
    out.push(sum);
  }
  return out;
}
