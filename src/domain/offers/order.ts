// Aceptar una oferta: pedido, cargo a la cuenta y tarea para prepararlo. El cupo y el cargo los
// resuelve la base en un solo paso (place_guest_order), así un doble toque no cobra dos veces y dos
// personas no se llevan el último lugar. Con Mercado Pago también queda en la cuenta: si no lo paga,
// aparece al hacer la salida.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import { createGuestTask } from "@/domain/concierge/tasks";
import { registerPayment } from "@/domain/pms/folio";
import { localToUtc } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";
import { eligibleOffers, type OfferStay } from "./next";

type Db = SupabaseClient<Database>;

export type OrderError = "no_disponible" | "sin_cupo" | "cerrada";
export const ORDER_ERROR_TEXT: Record<OrderError, string> = {
  no_disponible: "Eso ya no está disponible. Escribile a recepción y lo vemos.",
  sin_cupo:
    "No queda lugar para ese día. Escribile a recepción y buscamos otra opción.",
  cerrada: "Tu estadía ya está cerrada. Escribile a recepción.",
};

export type PlaceOrder = {
  offerId: string;
  quantity: number;
  payment: "folio" | "mercadopago";
  note: string;
  /** Clave del intento: repetida devuelve el mismo pedido. */
  ref: string;
  checkInTime: string;
  now?: Date;
};

/** Minutos para tenerlo listo cuando es para hoy. */
const TODAY_MINUTES = 60;

export async function placeOrder(
  db: Db,
  stay: OfferStay,
  o: PlaceOrder,
): Promise<
  | { ok: true; orderId: string; name: string; totalCents: number }
  | { ok: false; error: OrderError }
> {
  const now = o.now ?? new Date();
  // Un reintento del mismo pedido ya no figura entre las disponibles: se busca primero.
  const { data: previous, error: readError } = await db
    .from("orders")
    .select("id, items, total_cents, service_date, status")
    .eq("property_id", stay.propertyId)
    .eq("reservation_id", stay.reservationId)
    .eq("client_ref", o.ref)
    .maybeSingle();
  if (readError) throw new Error(`pedido: ${readError.message}`);
  const offers = previous ? null : await eligibleOffers(db, stay, now);
  if (!previous && !offers) return { ok: false, error: "cerrada" };
  const offer = offers?.offers.find((x) => x.id === o.offerId);
  if (!previous && !offer) return { ok: false, error: "no_disponible" };
  if (previous) {
    const first = (previous.items as { name?: string; quantity?: number }[])[0];
    // Si el primer intento se cortó antes de crear la tarea, se crea ahora (la clave evita otra igual).
    if (previous.status === "requested" || previous.status === "confirmed")
      await prepareTask(db, stay, o, now, {
        orderId: previous.id,
        name: first?.name ?? "Pedido",
        quantity: first?.quantity ?? 1,
        serviceDate: previous.service_date ?? stay.today,
        late: false,
      });
    return {
      ok: true,
      orderId: previous.id,
      name: first?.name ?? "",
      totalCents: Number(previous.total_cents),
    };
  }
  if (!offer || !offers) return { ok: false, error: "no_disponible" };

  const { data: impression, error: impressionError } = await db
    .from("offer_impressions")
    .select("id")
    .eq("reservation_id", stay.reservationId)
    .eq("offer_id", offer.id)
    .eq("accepted", false)
    .neq("channel", "web")
    .order("shown_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (impressionError) throw new Error(`pedido: ${impressionError.message}`);
  const { data: orderId, error } = await db.rpc("place_guest_order", {
    p_reservation_id: stay.reservationId,
    p_offer_id: offer.id,
    p_quantity: o.quantity,
    p_ref: o.ref,
    p_payment: o.payment,
    p_date: offer.serviceDate,
    p_impression_id: impression?.id,
  });
  if (error) {
    if (error.message.includes("sin_cupo"))
      return { ok: false, error: "sin_cupo" };
    if (
      /oferta_no_disponible|fecha_invalida|pedido_invalido/.test(error.message)
    )
      return { ok: false, error: "no_disponible" };
    if (error.message.includes("estado_invalido"))
      return { ok: false, error: "cerrada" };
    throw new Error(`pedido: ${error.message}`);
  }
  const totalCents = offer.priceCents * o.quantity;
  await prepareTask(db, stay, o, now, {
    orderId,
    name: offer.name,
    quantity: o.quantity,
    serviceDate: offer.serviceDate,
    late: offer.category === "late_checkout",
  });
  const props = {
    order_id: orderId,
    offer_id: offer.id,
    offer: offer.name,
    quantity: o.quantity,
    payment: o.payment,
    reservation_id: stay.reservationId,
    window: offers.window,
    segment: offers.segment,
  };
  const base = {
    orgId: stay.orgId,
    propertyId: stay.propertyId,
    guestId: stay.guestId,
    source: "web" as const,
    confidence: "verified" as const,
    properties: props,
  };
  await track(db, {
    ...base,
    name: "order_placed",
    dedupKey: `order:${orderId}`,
    valueCents: totalCents,
    currency: stay.currency === "USD" ? "USD" : "ARS",
  });
  if (impression)
    await track(db, {
      ...base,
      name: "offer_accepted",
      dedupKey: `offer_accepted:${impression.id}`,
    });
  return { ok: true, orderId, name: offer.name, totalCents };
}

async function prepareTask(
  db: Db,
  stay: OfferStay,
  o: PlaceOrder,
  now: Date,
  p: {
    orderId: string;
    name: string;
    quantity: number;
    serviceDate: string;
    late: boolean;
  },
) {
  const today = p.serviceDate === stay.today && stay.status === "checked_in";
  const due = today
    ? now.getTime() + TODAY_MINUTES * 60_000
    : // Lo de otro día tiene que estar a la hora de entrada; la salida tardía se confirma a la mañana.
      localToUtc(
        p.serviceDate,
        p.late ? "09:00" : o.checkInTime,
        stay.timezone,
      ).getTime();
  await createGuestTask(db, {
    stay,
    type: "request",
    title: `Preparar: ${p.name}${p.quantity > 1 ? ` x${p.quantity}` : ""}`,
    details: o.note,
    priority: "normal",
    minutes: Math.max(Math.round((due - now.getTime()) / 60_000), 15),
    origin: "guest_app",
    ref: `order:${p.orderId}`,
    now,
  });
}

export type SettleOutcome =
  | { status: "order_paid"; orderId: string }
  | { status: "duplicate"; paymentId: string }
  | { status: "rejected"; reason: string; orderId: string };

/** Registra el pago de un pedido en la cuenta. La clave del pago es el pedido: no entra dos veces. */
export async function settleOrder(
  db: Db,
  p: {
    orderId: string;
    amountCents: number;
    currency: string;
    paymentId: string;
    simulated: boolean;
  },
): Promise<SettleOutcome> {
  const { data: o, error } = await db
    .from("orders")
    .select("id, reservation_id, total_cents, currency, status, paid_at")
    .eq("id", p.orderId)
    .single();
  if (error) throw new Error(`pago del pedido: ${error.message}`);
  if (o.paid_at) return { status: "duplicate", paymentId: p.paymentId };
  const reject = (reason: string): SettleOutcome => ({
    status: "rejected",
    reason,
    orderId: o.id,
  });
  if (!o.reservation_id) return reject("sin_reserva");
  if (Number(o.total_cents) !== p.amountCents || o.currency !== p.currency)
    return reject("monto");
  if (o.status === "cancelled") return reject("pedido_anulado");
  const r = await registerPayment(db, {
    reservationId: o.reservation_id,
    method: "mercadopago",
    amountCents: p.amountCents,
    ref: `order:${o.id}`,
    detail: p.simulated
      ? "Pedido del conserje (pago de prueba)"
      : `Pedido del conserje, pago ${p.paymentId}`,
  });
  if (!r.ok) {
    // Un corte de la base se reintenta; una regla (ya pagó todo en recepción) la mira una persona.
    if (r.error === "desconocido")
      throw new Error("pago del pedido: no se pudo registrar");
    return reject(r.error);
  }
  const { error: e } = await db
    .from("orders")
    .update({ paid_at: new Date().toISOString() })
    .eq("id", o.id);
  if (e) throw new Error(`pago del pedido: ${e.message}`);
  return { status: "order_paid", orderId: o.id };
}
