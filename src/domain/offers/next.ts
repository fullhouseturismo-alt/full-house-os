// Próxima oferta de una estadía: junta las que se pueden vender ahora (momento, tipo de huésped, cupo
// del día, lugar real para salida tardía) y destaca una sola, elegida por bandit.ts. Si la persona se
// quejó o puntuó bajo, no se destaca nada: primero se resuelve.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { StayRef } from "@/domain/concierge/tasks";
import { chooseArm, type Counts, type Rng } from "./bandit";
import {
  segmentOf,
  serviceDate,
  windowAt,
  type OfferCategory,
  type OfferWindow,
  type Segment,
} from "./moments";

type Db = SupabaseClient<Database>;
const DAY = 86_400_000;
/** Mostrada en dos días distintos sin que la acepte: se deja de insistir con esa. */
const MAX_DAYS_SHOWN = 2;

export type OfferStay = StayRef & {
  status: string;
  checkIn: string;
  checkOut: string;
  timezone: string;
  adults: number;
  children: number;
  currency: string;
  today: string;
};

export type StayOffer = {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  marginCents: number;
  category: OfferCategory;
  imagePath: string | null;
  serviceDate: string;
  /** Cuántas quedan para ese día; null si no tiene tope. */
  left: number | null;
};

export type NextOffers = {
  window: OfferWindow;
  segment: Segment;
  /** La oferta destacada: una por vez. */
  featured: StayOffer | null;
  others: StayOffer[];
};

/** ¿La unidad queda libre para salir más tarde o entrar antes? Sin unidad asignada no se promete. */
async function turnFree(
  db: Db,
  stay: OfferStay,
  at: "late_checkout" | "early_checkin",
): Promise<boolean> {
  if (!stay.unitId) return false;
  const late = at === "late_checkout";
  const { count, error } = await db
    .from("reservation_units")
    .select("id, reservations!inner(check_in, check_out, status)", {
      count: "exact",
      head: true,
    })
    .eq("unit_id", stay.unitId)
    .eq("active", true)
    .neq("reservation_id", stay.reservationId)
    .eq(
      late ? "reservations.check_in" : "reservations.check_out",
      late ? stay.checkOut : stay.checkIn,
    );
  if (error) throw new Error(`ofertas: ${error.message}`);
  return (count ?? 0) === 0;
}

/** Ofertas que esta estadía puede pedir ahora mismo. */
export async function eligibleOffers(db: Db, stay: OfferStay, now: Date) {
  const window = windowAt(stay, now);
  if (!window) return null;
  const segment = segmentOf(stay);
  const [{ data: rows, error }, { data: orders, error: ordersError }] =
    await Promise.all([
      db
        .from("offers")
        .select(
          "id, name, description, category, price_cents, cost_cents, image_path, segments, daily_capacity",
        )
        .eq("property_id", stay.propertyId)
        .eq("active", true)
        .eq("currency", stay.currency)
        .gt("price_cents", 0)
        .contains("windows", [window])
        .order("price_cents")
        .limit(60),
      db
        .from("orders")
        .select("items")
        .eq("reservation_id", stay.reservationId)
        .neq("status", "cancelled"),
    ]);
  if (error ?? ordersError)
    throw new Error(`ofertas: ${(error ?? ordersError)!.message}`);
  const taken = new Set(
    (orders ?? []).flatMap((o) =>
      Array.isArray(o.items)
        ? o.items.map((i) => (i as { offer_id?: string } | null)?.offer_id)
        : [],
    ),
  );
  const offers: StayOffer[] = [];
  for (const o of rows) {
    if (taken.has(o.id)) continue;
    if (o.segments.length && !o.segments.includes(segment)) continue;
    // Una mejora de unidad depende del lugar que haya: la ofrece recepción, no el celular.
    if (o.category === "upgrade") continue;
    // La entrada temprana ya no sirve si la persona llegó.
    if (o.category === "early_checkin" && stay.status !== "confirmed") continue;
    if (
      (o.category === "late_checkout" || o.category === "early_checkin") &&
      !(await turnFree(db, stay, o.category))
    )
      continue;
    const date = serviceDate(o.category, stay, stay.today);
    let left: number | null = null;
    if (o.daily_capacity !== null) {
      const { data: used, error: e } = await db.rpc("offer_units_taken", {
        p_offer_id: o.id,
        p_date: date,
      });
      if (e) throw new Error(`ofertas: ${e.message}`);
      left = o.daily_capacity - Number(used);
      if (left <= 0) continue;
    }
    offers.push({
      id: o.id,
      name: o.name,
      description: o.description,
      priceCents: Number(o.price_cents),
      marginCents: Number(o.price_cents) - Number(o.cost_cents),
      category: o.category,
      imagePath: o.image_path,
      serviceDate: date,
      left,
    });
  }
  return { window, segment, offers };
}

/** Queja o puntaje bajo reciente, o algo suyo sin resolver: no es momento de vender. */
async function silenced(db: Db, stay: OfferStay, now: Date): Promise<boolean> {
  if (!stay.guestId) return false;
  const since = new Date(now.getTime() - 60 * DAY).toISOString();
  const [feedback, pulses, open] = await Promise.all([
    db
      .from("feedback_items")
      .select("id")
      .eq("guest_id", stay.guestId)
      .lte("sentiment", -1)
      .gte("created_at", since)
      .limit(1),
    db
      .from("events")
      .select("properties")
      .eq("guest_id", stay.guestId)
      .in("name", ["pulse_answered", "nps_answered"])
      .gte("occurred_at", since)
      .limit(20),
    db
      .from("tasks")
      .select("id")
      .eq("reservation_id", stay.reservationId)
      .in("type", ["recovery", "incident"])
      .in("status", ["open", "in_progress"])
      .limit(1),
  ]);
  const error = feedback.error ?? pulses.error ?? open.error;
  if (error) throw new Error(`ofertas: ${error.message}`);
  return (
    feedback.data!.length > 0 ||
    open.data!.length > 0 ||
    pulses.data!.some((e) => {
      const score = Number((e.properties as { score?: unknown } | null)?.score);
      return Number.isFinite(score) && score <= 3;
    })
  );
}

export async function nextOffers(
  db: Db,
  stay: OfferStay,
  opts: { now?: Date; rng?: Rng } = {},
): Promise<NextOffers | null> {
  const now = opts.now ?? new Date();
  const e = await eligibleOffers(db, stay, now);
  if (!e) return null;
  const none = {
    window: e.window,
    segment: e.segment,
    featured: null,
    others: e.offers,
  };
  if (!e.offers.length || (await silenced(db, stay, now))) return none;

  const { data: seen, error } = await db
    .from("offer_impressions")
    .select("offer_id, window, channel, accepted, shown_on")
    .eq("reservation_id", stay.reservationId)
    .neq("channel", "web")
    .order("shown_at", { ascending: false })
    .limit(200);
  if (error) throw new Error(`ofertas: ${error.message}`);
  // Una por vez: si hoy ya aceptó la destacada, no se empuja otra hasta el próximo momento.
  if (
    seen.some(
      (i) => i.accepted && i.shown_on === stay.today && i.window === e.window,
    )
  )
    return none;
  // La que ya vio hoy, o la que le llegó por mensaje en este mismo momento, sigue siendo esa.
  const current = seen.find(
    (i) =>
      i.window === e.window &&
      !i.accepted &&
      (i.shown_on === stay.today || i.channel !== "guest_app") &&
      e.offers.some((o) => o.id === i.offer_id),
  );
  let chosen = current?.offer_id ?? null;
  if (!chosen) {
    const days = new Map<string, Set<string | null>>();
    for (const i of seen)
      days.set(i.offer_id, (days.get(i.offer_id) ?? new Set()).add(i.shown_on));
    const pool = e.offers.filter(
      (o) => (days.get(o.id)?.size ?? 0) < MAX_DAYS_SHOWN,
    );
    const [own, prior] = await Promise.all([
      db.rpc("offer_learning", { p_property_id: stay.propertyId }),
      db.rpc("offer_priors"),
    ]);
    if (own.error ?? prior.error)
      throw new Error(`ofertas: ${(own.error ?? prior.error)!.message}`);
    const zero: Counts = { shown: 0, accepted: 0 };
    chosen = chooseArm(
      pool.map((o) => ({
        id: o.id,
        marginCents: o.marginCents,
        own:
          own.data!.find(
            (x) =>
              x.offer_id === o.id &&
              x.segment === e.segment &&
              x.window === e.window,
          ) ?? zero,
        prior:
          prior.data!.find(
            (x) => x.category === o.category && x.window === e.window,
          ) ?? zero,
      })),
      opts.rng,
    );
  }
  const featured = e.offers.find((o) => o.id === chosen) ?? null;
  return { ...none, featured, others: e.offers.filter((o) => o !== featured) };
}

/** Anota que la oferta se mostró. Una vez por día, momento y canal: recargar la página no suma. */
export async function recordShown(
  db: Db,
  stay: OfferStay,
  s: {
    offerId: string;
    window: OfferWindow;
    segment: Segment;
    channel: "guest_app" | "whatsapp" | "email";
  },
): Promise<void> {
  const { error } = await db.from("offer_impressions").insert({
    org_id: stay.orgId,
    property_id: stay.propertyId,
    offer_id: s.offerId,
    guest_id: stay.guestId,
    reservation_id: stay.reservationId,
    window: s.window,
    segment: s.segment,
    channel: s.channel,
    shown_on: stay.today,
  });
  // 23505: ya estaba anotada hoy.
  if (error && error.code !== "23505")
    throw new Error(`ofertas: ${error.message}`);
}
