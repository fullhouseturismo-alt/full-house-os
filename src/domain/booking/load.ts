// Lee de la base lo que necesita el cotizador (tipos, disponibilidad por noche, restricciones,
// tarifas y planes) para un rango de fechas, y arma las cotizaciones en la tabla quotes.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import {
  addDays,
  depositCents,
  priceStay,
  type StayData,
  type StayRequest,
} from "./stay";

type Db = SupabaseClient<Database>;

export type RatePlanInfo = {
  id: string;
  name: string;
  depositPct: number;
  includes: string | null;
  refundable: boolean;
};

/** Datos del cotizador entre `from` y `to` (el día `to` incluido, para restricciones de salida). */
export async function loadStayData(
  db: Db,
  propertyId: string,
  from: string,
  to: string,
): Promise<StayData & { ratePlans: RatePlanInfo[] }> {
  const [types, avail, restr, rates, plans] = await Promise.all([
    db
      .from("unit_types")
      .select("id, name, max_adults, max_children, max_occupancy")
      .eq("property_id", propertyId)
      .order("sort_order"),
    db.rpc("availability", {
      p_property_id: propertyId,
      p_check_in: from,
      p_check_out: addDays(to, 1),
    }),
    db
      .from("restrictions")
      .select(
        "unit_type_id, rate_plan_id, date, closed, closed_to_arrival, closed_to_departure, min_nights, max_nights",
      )
      .eq("property_id", propertyId)
      .is("channel", null)
      .gte("date", from)
      .lte("date", to),
    db
      .from("rates")
      .select(
        "unit_type_id, rate_plan_id, date, price_cents, extra_adult_cents, extra_child_cents",
      )
      .eq("property_id", propertyId)
      .gte("date", from)
      .lte("date", to),
    db
      .from("rate_plans")
      .select("id, name, deposit_pct, includes, refundable")
      .eq("property_id", propertyId)
      .eq("active", true),
  ]);
  if (avail.error) throw new Error(`availability: ${avail.error.message}`);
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
      available: n.available,
      verified: n.verified,
    })),
    restrictions: (restr.data ?? []).map((r) => ({
      unitTypeId: r.unit_type_id,
      ratePlanId: r.rate_plan_id,
      date: r.date,
      closed: r.closed,
      closedToArrival: r.closed_to_arrival,
      closedToDeparture: r.closed_to_departure,
      minNights: r.min_nights,
      maxNights: r.max_nights,
    })),
    rates: (rates.data ?? []).map((r) => ({
      unitTypeId: r.unit_type_id,
      ratePlanId: r.rate_plan_id,
      date: r.date,
      priceCents: Number(r.price_cents),
      extraAdultCents: Number(r.extra_adult_cents),
      extraChildCents: Number(r.extra_child_cents),
    })),
    ratePlans: (plans.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      depositPct: Number(p.deposit_pct),
      includes: p.includes,
      refundable: p.refundable,
    })),
  };
}

export type QuoteInput = StayRequest & {
  orgId: string;
  propertyId: string;
  currency: string;
  unitTypeId: string;
  ratePlanId?: string | null;
  guestId?: string | null;
  opportunityId?: string | null;
  createdByType: "ai" | "human";
  validHours?: number;
};

export type QuoteResult =
  | {
      ok: true;
      quoteId: string;
      unitType: string;
      ratePlan: string;
      includes: string | null;
      nights: number;
      totalCents: number;
      depositCents: number;
      depositPct: number;
      validUntil: string;
      verified: boolean;
      paymentOptions: {
        method: string;
        adjustmentPct: number;
        totalCents: number;
      }[];
    }
  | {
      ok: false;
      reason: "unavailable" | "no_rate" | "unknown_unit_type";
      detail?: string;
    };

/** Cotiza y guarda la cotización. Revisa disponibilidad de nuevo: nunca cotiza lo que no hay. */
export async function createQuote(
  db: Db,
  input: QuoteInput,
): Promise<QuoteResult> {
  const { evaluateStay } = await import("./stay");
  const data = await loadStayData(
    db,
    input.propertyId,
    input.checkIn,
    input.checkOut,
  );
  const option = evaluateStay(data, input).find(
    (o) => o.unitTypeId === input.unitTypeId,
  );
  if (!option) return { ok: false, reason: "unknown_unit_type" };
  if (!option.ok)
    return { ok: false, reason: "unavailable", detail: option.reason };
  const plan =
    data.ratePlans.find((p) => p.id === input.ratePlanId) ?? data.ratePlans[0];
  if (!plan) return { ok: false, reason: "no_rate" };
  const price = priceStay(data, input.unitTypeId, plan.id, input);
  if (!price) return { ok: false, reason: "no_rate" };

  const { data: rules } = await db
    .from("payment_price_rules")
    .select("method, adjustment_pct")
    .eq("property_id", input.propertyId);
  const paymentOptions = (rules ?? []).map((r) => ({
    method: r.method,
    adjustmentPct: Number(r.adjustment_pct),
    totalCents: Math.round(
      (price.totalCents * (100 + Number(r.adjustment_pct))) / 100,
    ),
  }));
  const deposit = depositCents(price.totalCents, plan.depositPct);
  const validUntil = new Date(
    Date.now() + (input.validHours ?? 48) * 3_600_000,
  ).toISOString();
  const items = {
    unit_type_id: input.unitTypeId,
    unit_type: option.name,
    rate_plan_id: plan.id,
    rate_plan: plan.name,
    check_in: input.checkIn,
    check_out: input.checkOut,
    adults: input.adults,
    children: input.children,
    children_ages: input.childrenAges ?? [],
    nightly: price.nightly,
  };
  const { data: row, error } = await db
    .from("quotes")
    .insert({
      org_id: input.orgId,
      property_id: input.propertyId,
      guest_id: input.guestId ?? null,
      opportunity_id: input.opportunityId ?? null,
      currency: input.currency,
      subtotal_cents: price.totalCents,
      total_cents: price.totalCents,
      deposit_cents: deposit,
      items: items as unknown as NonNullable<Json>,
      payment_options: paymentOptions as unknown as NonNullable<Json>,
      availability_verified: option.verified,
      valid_until: validUntil,
      status: "sent",
      created_by_type: input.createdByType,
    })
    .select("id")
    .single();
  if (error || !row)
    throw new Error(`No se pudo guardar la cotización: ${error?.message}`);
  return {
    ok: true,
    quoteId: row.id,
    unitType: option.name,
    ratePlan: plan.name,
    includes: plan.includes,
    nights: option.nights,
    totalCents: price.totalCents,
    depositCents: deposit,
    depositPct: plan.depositPct,
    validUntil,
    verified: option.verified,
    paymentOptions,
  };
}
