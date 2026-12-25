// Lee de la base lo que necesita el cotizador (tipos, disponibilidad por noche, restricciones,
// tarifas, planes, ajustes por canal y por medio de pago) para un rango de fechas, cotiza con
// quoteStay() y, si se pide, guarda la cotización en la tabla quotes.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { toLocalDateString } from "@/lib/dates";
import { fetchAllPages } from "@/lib/supabase/pages";
import {
  quoteStay,
  withMatchedTotal,
  type QuoteData,
  type QuoteFailure,
  type RatePlanInfo,
  type StayQuote,
} from "./quote";
import { activeHold } from "@/domain/pms/hold";
import { addDays, type StayRequest } from "./stay";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;
type Channel = Database["public"]["Enums"]["booking_channel"];

export type { RatePlanInfo } from "./quote";

/**
 * Datos del cotizador entre `from` y `to` (el día `to` incluido, para restricciones de salida).
 * Trae las restricciones de todos los canales: el filtro por canal lo hace el cotizador. Con
 * canal, la disponibilidad tiene en cuenta los bloqueos de cupo de ese canal (channel_buffer).
 * Si falla cualquier lectura, corta: sin un ajuste o una restricción el precio saldría mal.
 * `holdQuoteId`: reserva web a medias de quien mira; la fecha que tiene guardada no le juega en contra.
 */
export async function loadStayData(
  raw: Db,
  propertyId: string,
  from: string,
  to: string,
  channel?: Channel | null,
  holdQuoteId?: string | null,
): Promise<QuoteData> {
  const db = strictReads(raw);
  const [types, avail, restr, rates, plans, channelAdj, payRules, hold] =
    await Promise.all([
      db
        .from("unit_types")
        .select("id, name, max_adults, max_children, max_occupancy")
        .eq("property_id", propertyId)
        .order("sort_order"),
      fetchAllPages((a, b) =>
        db
          .rpc("availability", {
            p_property_id: propertyId,
            p_check_in: from,
            p_check_out: addDays(to, 1),
            ...(channel ? { p_channel: channel } : {}),
          })
          .range(a, b),
      ),
      fetchAllPages((a, b) =>
        db
          .from("restrictions")
          .select(
            "unit_type_id, rate_plan_id, channel, date, closed, closed_to_arrival, closed_to_departure, min_nights, max_nights, min_advance_days, max_advance_days",
          )
          .eq("property_id", propertyId)
          .gte("date", from)
          .lte("date", to)
          .order("id")
          .range(a, b),
      ),
      fetchAllPages((a, b) =>
        db
          .from("rates")
          .select(
            "unit_type_id, rate_plan_id, date, price_cents, extra_adult_cents, extra_child_cents",
          )
          .eq("property_id", propertyId)
          .gte("date", from)
          .lte("date", to)
          .order("id")
          .range(a, b),
      ),
      db
        .from("rate_plans")
        .select("id, name, deposit_pct, includes, refundable")
        .eq("property_id", propertyId)
        .eq("active", true)
        .order("created_at"),
      db
        .from("channel_adjustments")
        .select("channel, adjustment_pct")
        .eq("property_id", propertyId)
        .eq("active", true),
      db
        .from("payment_price_rules")
        .select("method, adjustment_pct")
        .eq("property_id", propertyId)
        .order("method"),
      holdQuoteId ? activeHold(db, holdQuoteId) : null,
    ]);
  const own = (typeId: string, night: string) =>
    hold?.unitTypeId === typeId && night >= hold.startsOn && night < hold.endsOn
      ? 1
      : 0;
  return {
    unitTypes: (types.data ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      maxAdults: t.max_adults,
      maxChildren: t.max_children,
      maxOccupancy: t.max_occupancy,
    })),
    nights: (avail.data ?? []).map((n) => ({
      unitTypeId: n.unit_type_id,
      night: n.night,
      available: n.available + own(n.unit_type_id, n.night),
      verified: n.verified,
    })),
    restrictions: (restr.data ?? []).map((r) => ({
      unitTypeId: r.unit_type_id,
      ratePlanId: r.rate_plan_id,
      channel: r.channel,
      date: r.date,
      closed: r.closed,
      closedToArrival: r.closed_to_arrival,
      closedToDeparture: r.closed_to_departure,
      minNights: r.min_nights,
      maxNights: r.max_nights,
      minAdvanceDays: r.min_advance_days,
      maxAdvanceDays: r.max_advance_days,
    })),
    rates: (rates.data ?? []).map((r) => ({
      unitTypeId: r.unit_type_id,
      ratePlanId: r.rate_plan_id,
      date: r.date,
      priceCents: Number(r.price_cents),
      extraAdultCents: Number(r.extra_adult_cents),
      extraChildCents: Number(r.extra_child_cents),
    })),
    ratePlans: (plans.data ?? []).map((p): RatePlanInfo => ({
      id: p.id,
      name: p.name,
      depositPct: Number(p.deposit_pct),
      includes: p.includes,
      refundable: p.refundable,
    })),
    channelAdjustments: (channelAdj.data ?? []).map((c) => ({
      channel: c.channel,
      adjustmentPct: Number(c.adjustment_pct),
    })),
    paymentRules: (payRules.data ?? []).map((r) => ({
      method: r.method,
      adjustmentPct: Number(r.adjustment_pct),
    })),
  };
}

export type PreviewInput = StayRequest & {
  propertyId: string;
  unitTypeId: string;
  ratePlanId?: string | null;
  /** Canal de venta (booking, airbnb, direct_web...). Sin canal: venta directa. */
  channel?: Channel | null;
  /** Hoy en la hora del alojamiento. Si no viene, se toma hoy en Argentina. */
  today?: string;
  validHours?: number;
  now?: Date;
  /** Reserva web a medias de quien pide: su propia fecha guardada no cuenta como ocupada. */
  holdQuoteId?: string | null;
};

/** Cotiza sin guardar (panel y motor de reservas). Lee la disponibilidad en el momento. */
export async function previewQuote(
  db: Db,
  input: PreviewInput,
): Promise<StayQuote | QuoteFailure> {
  const data = await loadStayData(
    db,
    input.propertyId,
    input.checkIn,
    input.checkOut,
    input.channel,
    input.holdQuoteId,
  );
  const now = input.now ?? new Date();
  return quoteStay(data, {
    ...input,
    today: input.today ?? toLocalDateString(now),
    now,
  });
}

export type QuoteInput = PreviewInput & {
  orgId: string;
  currency: string;
  guestId?: string | null;
  opportunityId?: string | null;
  createdByType: "ai" | "human" | "web";
  /** Precio igualado al de Booking: el total que se cobra y el normal del que salió. */
  match?: { totalCents: number; normalCents: number };
  /** Solo reservas web: idioma, extras, origen de la visita y datos que viajan con la cotización. */
  web?: {
    language: string;
    extras: NonNullable<Json>;
    /** Extras que se cobran con la seña: se suman enteros a la del alojamiento. */
    depositExtrasCents: number;
    attribution: NonNullable<Json>;
    items: Record<string, Json>;
  };
};

export type QuoteResult =
  | {
      ok: true;
      quoteId: string;
      unitType: string;
      ratePlan: string;
      includes: string | null;
      nights: number;
      subtotalCents: number;
      channelAdjustmentPct: number;
      totalCents: number;
      depositCents: number;
      depositPct: number;
      validUntil: string;
      verified: boolean;
      nightly: StayQuote["nightly"];
      paymentOptions: StayQuote["paymentOptions"];
    }
  | {
      ok: false;
      reason: "unavailable" | "no_rate" | "unknown_unit_type";
      detail?: string;
    };

/** Misma cotización que la real, sin guardarla. */
export async function simulateQuote(
  db: Db,
  input: QuoteInput,
): Promise<QuoteResult> {
  const normal = await previewQuote(db, input);
  if (!normal.ok)
    return normal.reason === "unknown_unit_type"
      ? { ok: false, reason: "unknown_unit_type" }
      : normal.reason === "no_rate" || normal.reason === "unknown_rate_plan"
        ? { ok: false, reason: "no_rate" }
        : { ok: false, reason: "unavailable", detail: normal.reason };
  const q = input.match
    ? withMatchedTotal(normal, input.match.totalCents)
    : normal;
  return {
    ...q,
    ok: true,
    quoteId: crypto.randomUUID(),
    ratePlan: q.ratePlan.name,
    includes: q.ratePlan.includes,
  };
}

/** Cotiza y guarda la cotización. Revisa disponibilidad de nuevo: nunca cotiza lo que no hay. */
export async function createQuote(
  db: Db,
  input: QuoteInput,
): Promise<QuoteResult> {
  const normal = await previewQuote(db, input);
  const q =
    normal.ok && input.match
      ? withMatchedTotal(normal, input.match.totalCents)
      : normal;
  if (!q.ok) {
    if (q.reason === "unknown_unit_type")
      return { ok: false, reason: "unknown_unit_type" };
    if (q.reason === "no_rate" || q.reason === "unknown_rate_plan")
      return { ok: false, reason: "no_rate", detail: q.reason };
    return { ok: false, reason: "unavailable", detail: q.reason };
  }
  const deposit = q.depositCents + (input.web?.depositExtrasCents ?? 0);
  const items = {
    unit_type_id: q.unitTypeId,
    unit_type: q.unitType,
    rate_plan_id: q.ratePlan.id,
    rate_plan: q.ratePlan.name,
    channel: q.channel,
    check_in: input.checkIn,
    check_out: input.checkOut,
    adults: input.adults,
    children: input.children,
    children_ages: input.childrenAges ?? [],
    channel_adjustment_pct: q.channelAdjustmentPct,
    nightly: q.nightly,
    ...(input.match ? { normal_cents: input.match.normalCents } : {}),
    ...input.web?.items,
  };
  const { data: row, error } = await db
    .from("quotes")
    .insert({
      org_id: input.orgId,
      property_id: input.propertyId,
      guest_id: input.guestId ?? null,
      opportunity_id: input.opportunityId ?? null,
      currency: input.currency,
      subtotal_cents: q.subtotalCents,
      total_cents: q.totalCents,
      deposit_cents: deposit,
      items: items as unknown as NonNullable<Json>,
      payment_options: q.paymentOptions as unknown as NonNullable<Json>,
      availability_verified: q.verified,
      valid_until: q.validUntil,
      status: "sent",
      created_by_type: input.createdByType,
      ...(input.web
        ? {
            language: input.web.language,
            extras: input.web.extras,
            attribution: input.web.attribution,
          }
        : {}),
    })
    .select("id")
    .single();
  if (error || !row)
    throw new Error(`No se pudo guardar la cotización: ${error?.message}`);
  return {
    ok: true,
    quoteId: row.id,
    unitType: q.unitType,
    ratePlan: q.ratePlan.name,
    includes: q.ratePlan.includes,
    nights: q.nights,
    subtotalCents: q.subtotalCents,
    channelAdjustmentPct: q.channelAdjustmentPct,
    totalCents: q.totalCents,
    depositCents: deposit,
    depositPct: q.depositPct,
    validUntil: q.validUntil,
    verified: q.verified,
    nightly: q.nightly,
    paymentOptions: q.paymentOptions,
  };
}
