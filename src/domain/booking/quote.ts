// Cotizador único (vendedor IA, panel y motor de reservas), sin llamadas externas: con los datos
// ya leídos arma la cotización de una estadía en un tipo de unidad. Aplica restricciones (también
// las del canal), capacidad con chicos por edad, persona extra, ajuste por canal si es una OTA,
// opciones por medio de pago, seña según el plan y validez. Todo en centavos enteros.
import { AR_TZ, localToUtc } from "@/lib/dates";
import {
  applyPct,
  depositCents,
  evaluateStay,
  priceStay,
  type NightBreakdown,
  type StayContext,
  type StayData,
  type StayRequest,
  type UnavailableReason,
} from "./stay";

export type RatePlanInfo = {
  id: string;
  name: string;
  depositPct: number;
  includes: string | null;
  refundable: boolean;
};

export type ChannelAdjustment = { channel: string; adjustmentPct: number };
export type PaymentRule = { method: string; adjustmentPct: number };

/** Lo que necesita el cotizador además de la disponibilidad y las tarifas. */
export type QuoteData = StayData & {
  ratePlans: RatePlanInfo[];
  channelAdjustments?: ChannelAdjustment[];
  paymentRules?: PaymentRule[];
};

/** Canales que son OTA: solo en estos se aplica channel_adjustments. */
export const OTA_CHANNELS: ReadonlySet<string> = new Set([
  "booking",
  "airbnb",
  "expedia",
  "despegar",
  "google",
  "agoda",
  "hostelworld",
]);

export const DEFAULT_VALID_HOURS = 48;

export type QuoteRequest = StayRequest & {
  unitTypeId: string;
  ratePlanId?: string | null;
  /** Canal de venta. Sin canal se cotiza como venta directa sin restricciones de canal. */
  channel?: string | null;
  /** Hoy en la hora del alojamiento (YYYY-MM-DD), para la anticipación. */
  today?: string;
  /** Momento de la cotización (para la validez). */
  now: Date;
  validHours?: number;
};

export type QuoteNight = NightBreakdown & {
  /** Diferencia por canal de esa noche (puede ser 0). `cents` ya la incluye. */
  channelAdjustmentCents: number;
};

export type PaymentOption = {
  method: string;
  adjustmentPct: number;
  totalCents: number;
  depositCents: number;
};

export type StayQuote = {
  ok: true;
  unitTypeId: string;
  unitType: string;
  ratePlan: RatePlanInfo;
  channel: string | null;
  nights: number;
  nightly: QuoteNight[];
  /** Suma de las noches sin ajuste de canal. */
  subtotalCents: number;
  channelAdjustmentPct: number;
  /** Total a cobrar (con ajuste de canal, sin diferencia por medio de pago). */
  totalCents: number;
  depositPct: number;
  depositCents: number;
  paymentOptions: PaymentOption[];
  validUntil: string;
  verified: boolean;
  unitsFree: number;
};

export type QuoteFailure = {
  ok: false;
  reason: UnavailableReason | "unknown_unit_type" | "unknown_rate_plan";
  minNights?: number;
};

/**
 * La misma cotización con el total igualado al de Booking. La seña se calcula sobre el total nuevo y
 * no hay otra diferencia por medio de pago: sumada a la igualación, podría pasar el límite.
 */
export function withMatchedTotal(q: StayQuote, totalCents: number): StayQuote {
  let left = totalCents;
  const nightly = q.nightly.map((n, i) => {
    const cents =
      i === q.nightly.length - 1
        ? left
        : Math.round((n.cents * totalCents) / q.totalCents);
    left -= cents;
    return { ...n, cents };
  });
  return {
    ...q,
    nightly,
    totalCents,
    depositCents: depositCents(totalCents, q.depositPct),
    paymentOptions: [],
  };
}

/** Porcentaje del canal: solo OTA con ajuste activo; si no, 0. */
export function channelPct(
  adjustments: ChannelAdjustment[] | undefined,
  channel: string | null | undefined,
): number {
  if (!channel || !OTA_CHANNELS.has(channel)) return 0;
  return adjustments?.find((a) => a.channel === channel)?.adjustmentPct ?? 0;
}

/**
 * Validez: `validHours` desde ahora, pero nunca después del fin del día de llegada (23:59:59
 * en la hora del alojamiento): no tiene sentido una cotización vigente para una estadía empezada.
 */
export function quoteValidUntil(
  now: Date,
  checkIn: string,
  validHours = DEFAULT_VALID_HOURS,
  tz: string = AR_TZ,
): string {
  const byHours = now.getTime() + validHours * 3_600_000;
  const arrivalEnd = localToUtc(checkIn, "23:59", tz).getTime() + 59_000;
  return new Date(Math.min(byHours, arrivalEnd)).toISOString();
}

/** Cotiza una estadía. Nunca cotiza lo que no se puede vender. */
export function quoteStay(
  data: QuoteData,
  req: QuoteRequest,
): StayQuote | QuoteFailure {
  const type = data.unitTypes.find((t) => t.id === req.unitTypeId);
  if (!type) return { ok: false, reason: "unknown_unit_type" };
  if (req.ratePlanId && !data.ratePlans.some((p) => p.id === req.ratePlanId))
    return { ok: false, reason: "unknown_rate_plan" };

  const ctx: StayContext = {
    ratePlanId: req.ratePlanId ?? null,
    channel: req.channel ?? null,
    today: req.today,
    planOrder: data.ratePlans.map((p) => p.id),
  };
  // Solo cuentan las tarifas de planes activos (los que vienen en ratePlans).
  const active = new Set(data.ratePlans.map((p) => p.id));
  const scoped: StayData = {
    ...data,
    unitTypes: [type],
    rates: data.rates.filter((r) => active.has(r.ratePlanId)),
  };
  const option = evaluateStay(scoped, req, ctx)[0]!;
  if (!option.ok)
    return {
      ok: false,
      reason: option.reason ?? "no_rate",
      minNights: option.minNights,
    };
  const plan = data.ratePlans.find((p) => p.id === option.ratePlanId);
  if (!plan) return { ok: false, reason: "no_rate" };
  const price = priceStay(scoped, type.id, plan.id, req);
  if (!price) return { ok: false, reason: "no_rate" };

  const pct = channelPct(data.channelAdjustments, req.channel);
  // El ajuste de canal se aplica noche por noche y se redondea al centavo en cada una.
  const nightly: QuoteNight[] = price.nightly.map((n) => {
    const cents = applyPct(n.cents, pct);
    return { ...n, channelAdjustmentCents: cents - n.cents, cents };
  });
  const totalCents = nightly.reduce((s, n) => s + n.cents, 0);
  const deposit = depositCents(totalCents, plan.depositPct);
  // Diferencia por medio de pago: sobre el total, redondeada al centavo.
  const paymentOptions = (data.paymentRules ?? []).map((r) => {
    const t = applyPct(totalCents, r.adjustmentPct);
    return {
      method: r.method,
      adjustmentPct: r.adjustmentPct,
      totalCents: t,
      depositCents: depositCents(t, plan.depositPct),
    };
  });

  return {
    ok: true,
    unitTypeId: type.id,
    unitType: type.name,
    ratePlan: plan,
    channel: req.channel ?? null,
    nights: option.nights,
    nightly,
    subtotalCents: price.totalCents,
    channelAdjustmentPct: pct,
    totalCents,
    depositPct: plan.depositPct,
    depositCents: deposit,
    paymentOptions,
    validUntil: quoteValidUntil(req.now, req.checkIn, req.validHours),
    verified: option.verified,
    unitsFree: option.unitsFree,
  };
}
