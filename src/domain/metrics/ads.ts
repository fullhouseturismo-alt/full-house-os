// Números de pauta (docs/METRICAS.md, "Pauta"). Lógica pura: recibe lo que informó la plataforma y
// las consultas propias, y devuelve cada métrica con su etiqueta de confianza.
// Jerarquía (Matías, 16/12/2026): mandan el costo por seña y el ROAS real; el costo por consulta
// calificada es el indicador temprano, y la tasa de calificada a seña avisa si la calidad cae.
import type { Database } from "@/lib/supabase/database.types";

type Confidence = Database["public"]["Enums"]["confidence"];
type AdPlatform = Database["public"]["Enums"]["ad_platform"];

export type SpendFacts = {
  spend_cents: number;
  impressions: number;
  reach: number;
  outbound_clicks: number;
  video_3s_views: number;
  video_thruplays: number;
  conversations_started: number;
  platform_conversions: number;
};
export type LeadFacts = {
  platform: AdPlatform;
  campaign_id: string | null;
  adset_id: string | null;
  ad_id: string | null;
  day: string;
  qualified: boolean;
  deposit: boolean;
  deposit_day: string | null;
  revenue_ars_cents: number;
  revenue_usd_cents: number;
  origin_confidence: Confidence;
  deposit_confidence: Confidence;
};
/** Alcance que la plataforma informó para el período entero. */
export type ReachFacts = { impressions: number; reach: number };

export type Labeled = { value: number | null; confidence: Confidence };

export type AdMetrics = {
  spendCents: number;
  cpmCents: number | null;
  frequency: Labeled;
  outboundCtr: number | null;
  hookRate: number | null;
  holdRate: number | null;
  /** Consultas que informa la plataforma y su costo. */
  platformLeads: number;
  cplCents: number | null;
  platformConversions: number;
  qualified: number;
  deposits: number;
  cpqlCents: Labeled;
  costPerDepositCents: Labeled;
  leadToDeposit: Labeled;
  revenueCents: number;
  roas: Labeled;
  /** Solo la plata con origen y pago probados. */
  verifiedRoas: number | null;
  /** Señas en otra moneda que la de la cuenta: no entran al ROAS. */
  otherCurrencyDeposits: number;
};

const RANK: Record<Confidence, number> = {
  verified: 0,
  proxy: 1,
  hypothesis: 2,
};
/** La etiqueta de una cuenta es la más baja de sus entradas. */
export const lowest = (list: readonly Confidence[]): Confidence =>
  list.reduce<Confidence>((a, b) => (RANK[b] > RANK[a] ? b : a), "verified");

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const cost = (cents: number, n: number) =>
  n > 0 ? Math.round(cents / n) : null;

export const NO_SPEND: SpendFacts = {
  spend_cents: 0,
  impressions: 0,
  reach: 0,
  outbound_clicks: 0,
  video_3s_views: 0,
  video_thruplays: 0,
  conversations_started: 0,
  platform_conversions: 0,
};

export function adMetrics(
  s: SpendFacts,
  leads: readonly LeadFacts[],
  currency: "ARS" | "USD",
  period: ReachFacts | null = null,
): AdMetrics {
  const qualified = leads.filter((l) => l.qualified);
  const deposits = leads.filter((l) => l.deposit);
  const money = (l: LeadFacts) =>
    currency === "USD" ? l.revenue_usd_cents : l.revenue_ars_cents;
  const other = (l: LeadFacts) =>
    currency === "USD" ? l.revenue_ars_cents : l.revenue_usd_cents;
  const sum = (list: readonly LeadFacts[]) =>
    list.reduce((n, l) => n + money(l), 0);
  const leadLabel = lowest(qualified.map((l) => l.origin_confidence));
  const depositLabel = lowest(deposits.map((l) => l.deposit_confidence));
  const real = period && period.reach > 0 ? period : null;
  return {
    spendCents: s.spend_cents,
    cpmCents:
      s.impressions > 0
        ? Math.round((s.spend_cents * 1000) / s.impressions)
        : null,
    // Sin el alcance del período queda el promedio diario, que siempre da más bajo que el real.
    frequency: real
      ? { value: real.impressions / real.reach, confidence: "verified" }
      : { value: ratio(s.impressions, s.reach), confidence: "proxy" },
    outboundCtr: ratio(s.outbound_clicks, s.impressions),
    hookRate:
      s.video_3s_views > 0 ? ratio(s.video_3s_views, s.impressions) : null,
    holdRate: ratio(s.video_thruplays, s.video_3s_views),
    platformLeads: s.conversations_started,
    cplCents: cost(s.spend_cents, s.conversations_started),
    platformConversions: s.platform_conversions,
    qualified: qualified.length,
    deposits: deposits.length,
    cpqlCents: {
      value: cost(s.spend_cents, qualified.length),
      confidence: leadLabel,
    },
    costPerDepositCents: {
      value: cost(s.spend_cents, deposits.length),
      confidence: depositLabel,
    },
    leadToDeposit: {
      value: ratio(deposits.length, qualified.length),
      confidence: lowest([leadLabel, depositLabel]),
    },
    revenueCents: sum(deposits),
    roas: {
      value: ratio(sum(deposits), s.spend_cents),
      confidence: depositLabel,
    },
    verifiedRoas: ratio(
      sum(deposits.filter((l) => l.deposit_confidence === "verified")),
      s.spend_cents,
    ),
    otherCurrencyDeposits: deposits.filter((l) => !money(l) && other(l) > 0)
      .length,
  };
}

/** Con menos señas que estas, una sola reserva cambia el costo por seña: se mira el indicador temprano. */
export const MIN_DEPOSITS = 5;

export type FourParts<T> = {
  ad: T;
  metrics: AdMetrics;
  spendShare: number | null;
  /** Puesto dentro del conjunto, de menor a mayor. null: sin dato para comparar. */
  position: {
    frequency: number | null;
    cpm: number | null;
    costPerDeposit: number | null;
    cpql: number | null;
  };
};

function places(values: readonly (number | null)[]): (number | null)[] {
  return values.map((v) =>
    v === null ? null : 1 + values.filter((x) => x !== null && x < v).length,
  );
}

/** Lectura de 4 partes. Recibe los anuncios de un solo conjunto: nunca se mezclan conjuntos. */
export function fourParts<T>(
  ads: readonly { ad: T; metrics: AdMetrics }[],
): FourParts<T>[] {
  const total = ads.reduce((n, a) => n + a.metrics.spendCents, 0);
  const by = (f: (m: AdMetrics) => number | null) =>
    places(ads.map((a) => f(a.metrics)));
  const frequency = by((m) => m.frequency.value);
  const cpm = by((m) => m.cpmCents);
  const costPerDeposit = by((m) => m.costPerDepositCents.value);
  const cpql = by((m) => m.cpqlCents.value);
  return ads
    .map((a, i) => ({
      ...a,
      spendShare: ratio(a.metrics.spendCents, total),
      position: {
        frequency: frequency[i]!,
        cpm: cpm[i]!,
        costPerDeposit: costPerDeposit[i]!,
        cpql: cpql[i]!,
      },
    }))
    .sort((a, b) => b.metrics.spendCents - a.metrics.spendCents);
}

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** Días que se le dan a cada consulta para señar cuando se comparan dos períodos. */
export const MATURE_DAYS = 7;
const MIN_QUALIFIED = 10;
/** Caída mínima de la tasa para avisar: de 35 a 33 de cada 100 es azar. */
const MIN_RATE_DROP = 0.15;

/**
 * Tasa de calificada a seña comparable: solo consultas que ya tuvieron 7 días para señar, y solo las
 * señas de esos 7 días. Sin esto, el período más nuevo siempre parecería peor.
 */
export function matureRate(
  leads: readonly LeadFacts[],
  today: string,
): { rate: number | null; qualified: number } {
  const old = leads.filter(
    (l) => l.qualified && dayNumber(today) - dayNumber(l.day) >= MATURE_DAYS,
  );
  const paid = old.filter(
    (l) =>
      l.deposit &&
      l.deposit_day &&
      dayNumber(l.deposit_day) - dayNumber(l.day) <= MATURE_DAYS,
  );
  return { rate: ratio(paid.length, old.length), qualified: old.length };
}

/** El costo por consulta baja pero señan menos: la pauta está trayendo consultas peores. */
export function worseLeads(
  current: { metrics: AdMetrics; leads: readonly LeadFacts[] },
  previous: { metrics: AdMetrics; leads: readonly LeadFacts[] },
  today: string,
): { from: number; to: number } | null {
  const now = matureRate(current.leads, today);
  const before = matureRate(previous.leads, today);
  const a = current.metrics.cpqlCents.value;
  const b = previous.metrics.cpqlCents.value;
  if (
    a === null ||
    b === null ||
    now.rate === null ||
    before.rate === null ||
    now.qualified < MIN_QUALIFIED ||
    before.qualified < MIN_QUALIFIED
  )
    return null;
  return a < b && now.rate <= before.rate * (1 - MIN_RATE_DROP)
    ? { from: before.rate, to: now.rate }
    : null;
}

export type DayFacts = {
  date: string;
  frequency: number;
  impressions: number;
  outbound_clicks: number;
  video_3s_views: number;
};

/** Caída mínima de una semana a la otra: menos que esto es ruido. */
const MIN_DROP = 0.05;

/**
 * Fatiga creativa: frecuencia subiendo 3 días seguidos (4 días corridos) y, en los últimos 7 días, CTR
 * saliente y hook rate al menos 5% por debajo de los 7 anteriores. Se comparan semanas porque un día
 * suelto tiene pocos clics y marcaría anuncios sanos. Una foto no tiene hook rate: alcanza con el CTR.
 */
export function isFatigued(days: readonly DayFacts[]): boolean {
  const all = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const recent = all.slice(-4);
  if (recent.length < 4) return false;
  for (let i = 1; i < 4; i++)
    if (
      dayNumber(recent[i]!.date) - dayNumber(recent[i - 1]!.date) !== 1 ||
      recent[i]!.frequency <= recent[i - 1]!.frequency
    )
      return false;
  const end = dayNumber(recent[3]!.date);
  const week = (n: 0 | 1) => {
    const rows = all.filter(
      (d) => Math.floor((end - dayNumber(d.date)) / 7) === n,
    );
    const sum = (k: "impressions" | "outbound_clicks" | "video_3s_views") =>
      rows.reduce((t, d) => t + d[k], 0);
    const impressions = sum("impressions");
    return {
      ctr: ratio(sum("outbound_clicks"), impressions),
      hook: ratio(sum("video_3s_views"), impressions),
    };
  };
  const [now, before] = [week(0), week(1)];
  const fell = (a: number | null, b: number | null) =>
    a !== null && b !== null && b > 0 && a <= b * (1 - MIN_DROP);
  return (
    fell(now.ctr, before.ctr) && (!before.hook || fell(now.hook, before.hook))
  );
}
