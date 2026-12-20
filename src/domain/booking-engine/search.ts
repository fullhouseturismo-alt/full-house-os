// Búsqueda de la web de reservas: para las fechas y personas pedidas arma qué se puede reservar, con
// precio total y seña, y si no hay lugar las fechas más cercanas. Usa el mismo cotizador que el
// vendedor y el calendario, con el canal "web directa".
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadStayData } from "@/domain/booking/load";
import {
  quoteStay,
  type QuoteData,
  type QuoteFailure,
  type StayQuote,
} from "@/domain/booking/quote";
import {
  addDays,
  nearestAlternatives,
  type StayRequest,
} from "@/domain/booking/stay";
import type { Database } from "@/lib/supabase/database.types";
import { chargedWithDeposit } from "./extras";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;
export const WEB_CHANNEL = "direct_web" as const;
const AROUND_DAYS = 14;

export type TypeResult = {
  unitTypeId: string;
  plans: StayQuote[];
  failure: QuoteFailure | null;
  /** Hay lugar según lo último que sabemos, pero la fuente no está confirmada: no se vende sola. */
  unverified: boolean;
};

/** Un resultado por tipo de unidad, con todos los planes que se pueden vender. Sin base. */
export function searchTypes(
  data: QuoteData,
  req: StayRequest,
  today: string,
  now: Date,
): TypeResult[] {
  return data.unitTypes.map((t) => {
    const all = data.ratePlans
      .filter((p) =>
        data.rates.some((r) => r.ratePlanId === p.id && r.unitTypeId === t.id),
      )
      .map((p) =>
        quoteStay(data, {
          ...req,
          unitTypeId: t.id,
          ratePlanId: p.id,
          channel: WEB_CHANNEL,
          today,
          now,
        }),
      );
    const ok = all.filter(
      (q): q is StayQuote => q.ok && q.totalCents > 0 && q.depositCents > 0,
    );
    const plans = ok.filter((q) => q.verified);
    return {
      unitTypeId: t.id,
      plans,
      failure: ok.length
        ? null
        : (all.find((q): q is QuoteFailure => !q.ok) ?? {
            ok: false,
            reason: "no_rate",
          }),
      unverified: ok.length > 0 && plans.length === 0,
    };
  });
}

export async function searchStay(
  db: Db,
  propertyId: string,
  req: StayRequest,
  today: string,
  now = new Date(),
  holdQuoteId?: string | null,
): Promise<{
  types: TypeResult[];
  alternatives: { checkIn: string; checkOut: string }[];
}> {
  const from = addDays(req.checkIn, -AROUND_DAYS);
  const data = await loadStayData(
    db,
    propertyId,
    from < today ? today : from,
    addDays(req.checkOut, AROUND_DAYS),
    WEB_CHANNEL,
    holdQuoteId,
  );
  const types = searchTypes(data, req, today, now);
  const any = types.some((t) => t.plans.length || t.unverified);
  return {
    types,
    alternatives: any
      ? []
      : nearestAlternatives(data, req, today, AROUND_DAYS, 3, {
          channel: WEB_CHANNEL,
        })
          .filter((a) => a.options.some((o) => o.verified))
          .map(({ checkIn, checkOut }) => ({ checkIn, checkOut })),
  };
}

export type UnitTypeCard = {
  id: string;
  name: string;
  description: string | null;
  maxOccupancy: number;
  amenities: string[];
  photos: string[];
};

export async function loadUnitTypes(
  raw: Db,
  propertyId: string,
): Promise<UnitTypeCard[]> {
  const db = strictReads(raw);
  const { data, error } = await db
    .from("unit_types")
    .select(
      "id, name, description, max_occupancy, amenities, photos, units(id)",
    )
    .eq("property_id", propertyId)
    .eq("units.active", true)
    .order("sort_order");
  if (error) throw new Error(`tipos de unidad: ${error.message}`);
  return (data ?? [])
    .filter((t) => t.units.length > 0)
    .map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      maxOccupancy: t.max_occupancy,
      amenities: Array.isArray(t.amenities)
        ? t.amenities.filter((a): a is string => typeof a === "string")
        : [],
      photos: t.photos,
    }));
}

export const PRE_ARRIVAL = [
  "booking",
  "pre_arrival_7d",
  "pre_arrival_72h",
  "pre_arrival_24h",
] as const;
export type WebOffer = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  /** Entra en la seña; si no, se paga en el hotel. */
  withDeposit: boolean;
  window: (typeof PRE_ARRIVAL)[number];
};

/** Extras que se pueden sumar antes de llegar, en la moneda del alojamiento. Con fecha, saca los que no tienen cupo ese día. */
export async function loadWebOffers(
  raw: Db,
  propertyId: string,
  currency: string,
  checkIn?: string,
): Promise<WebOffer[]> {
  const db = strictReads(raw);
  const { data, error } = await db
    .from("offers")
    .select(
      "id, name, description, price_cents, windows, category, pay_at_property, daily_capacity",
    )
    .eq("property_id", propertyId)
    .eq("active", true)
    .eq("currency", currency)
    .gt("price_cents", 0)
    .overlaps("windows", [...PRE_ARRIVAL])
    .order("price_cents")
    .limit(8);
  if (error) throw new Error(`extras: ${error.message}`);
  const full = new Set<string>();
  if (checkIn)
    for (const o of data ?? []) {
      if (o.daily_capacity === null) continue;
      const { data: used, error: e } = await db.rpc("offer_units_taken", {
        p_offer_id: o.id,
        p_date: checkIn,
      });
      if (e) throw new Error(`extras: ${e.message}`);
      if (Number(used) >= o.daily_capacity) full.add(o.id);
    }
  return (data ?? [])
    .filter((o) => !full.has(o.id))
    .map((o) => ({
      id: o.id,
      name: o.name,
      description: o.description,
      priceCents: Number(o.price_cents),
      withDeposit: chargedWithDeposit({
        category: o.category,
        payAtProperty: o.pay_at_property,
      }),
      window: PRE_ARRIVAL.find((w) => o.windows.includes(w)) ?? "booking",
    }));
}
