// Arma las ofertas y los pedidos de una estadía para las páginas del huésped.
import "server-only";
import type { OfferCard } from "@/components/guest/offers";
import {
  nextOffers,
  type OfferStay,
  type StayOffer,
} from "@/domain/offers/next";
import { orderName } from "@/domain/offers/order-name";
import { mercadoPagoFor } from "@/integrations/mercadopago";
import { formatLongDate } from "@/lib/dates";
import type { GuestStay } from "@/lib/guest-link";
import { photoUrl } from "@/lib/photos";

export function offerStay(s: GuestStay): OfferStay {
  const r = s.reservation;
  return {
    ...s.ref,
    status: r.status,
    checkIn: r.check_in,
    checkOut: r.check_out,
    timezone: s.property.timezone,
    adults: r.adults,
    children: r.children,
    currency: r.currency,
    today: s.today,
  };
}

/** ¿Este alojamiento puede cobrar un pedido con Mercado Pago? */
async function canPayOnline(s: GuestStay): Promise<boolean> {
  try {
    const g = await mercadoPagoFor(s.db, s.ref.propertyId);
    return g.kind === "mock" || s.reservation.currency === "ARS";
  } catch {
    // Sin Mercado Pago conectado se ofrece solo la cuenta.
    return false;
  }
}

export async function guestOffers(s: GuestStay) {
  if (!s.open) return null;
  const next = await nextOffers(s.db, offerStay(s));
  if (!next || (!next.featured && !next.others.length)) return null;
  const card = (o: StayOffer): OfferCard => ({
    id: o.id,
    name: o.name,
    description: o.description,
    priceCents: o.priceCents,
    imageUrl: o.imagePath ? photoUrl(o.imagePath) : null,
    when:
      o.serviceDate === s.today
        ? ""
        : `para el ${formatLongDate(`${o.serviceDate}T12:00:00Z`)}`,
    left: o.left,
  });
  return {
    featured: next.featured && card(next.featured),
    others: next.others.map(card),
    currency:
      s.reservation.currency === "USD" ? ("USD" as const) : ("ARS" as const),
    online: await canPayOnline(s),
  };
}

export async function guestOrders(s: GuestStay) {
  const { data, error } = await s.db
    .from("orders")
    .select(
      "id, items, total_cents, currency, status, payment, paid_at, payment_link, mp_order_id",
    )
    .eq("reservation_id", s.ref.reservationId)
    .neq("status", "cancelled")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return data.map((o) => ({
    id: o.id,
    name: orderName(o.items),
    totalCents: Number(o.total_cents),
    currency: o.currency === "USD" ? ("USD" as const) : ("ARS" as const),
    delivered: o.status === "delivered",
    paid: !!o.paid_at,
    payUrl: o.payment === "mercadopago" && !o.paid_at ? o.payment_link : null,
    simulated: o.mp_order_id?.startsWith("MOCK-") ?? false,
  }));
}
export type GuestOrder = Awaited<ReturnType<typeof guestOrders>>[number];
