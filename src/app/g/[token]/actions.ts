"use server";
// Acciones del conserje. Públicas: la llave es el token de la estadía, que se vuelve a validar en
// cada una, y solo valen mientras la persona está alojada.
import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { REQUEST_KEYS } from "@/domain/concierge/settings";
import { createGuestRequest } from "@/domain/concierge/tasks";
import { eligibleOffers, recordShown } from "@/domain/offers/next";
import { ORDER_ERROR_TEXT, placeOrder } from "@/domain/offers/order";
import { mercadoPagoFor } from "@/integrations/mercadopago";
import { orderPaymentLink, payOrder } from "@/integrations/order-payment";
import { offerStay } from "@/lib/guest-offers";
import { recordPulse } from "@/integrations/pulse-reply";
import { notifyManager } from "@/integrations/notify-manager";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import {
  reviewLinkFor,
  satisfactionSettings,
} from "@/domain/satisfaction/settings";
import {
  saveSurvey,
  surveyOpen,
  trackReviewRequest,
} from "@/domain/satisfaction/survey";
import { readSoon } from "@/lib/read-soon";
import type { FormResult } from "@/lib/desk";
import { guestStay } from "@/lib/guest-link";
import { rateLimit } from "@/lib/rate-limit";

const no = (message: string): FormResult => ({ ok: false, message });
const CLOSED =
  "Los pedidos se habilitan cuando hacés el check-in en recepción.";
const SLOW =
  "Mandaste muchos pedidos seguidos. Esperá unos minutos o escribile a recepción.";
/** Pedidos sin resolver por estadía: más que esto es un error o un abuso. */
const MAX_OPEN = 15;

const Request = z.object({
  token: z.string().max(60),
  key: z.enum(REQUEST_KEYS),
  details: z.string().max(500).default(""),
  ref: z.uuid(),
});

export async function guestRequestAction(fd: FormData): Promise<FormResult> {
  const p = Request.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Elegí qué necesitás.");
  if (!rateLimit(`guest-request:${p.data.token}`, 12, 10 * 60_000))
    return no(SLOW);
  const s = await guestStay(p.data.token);
  if (!s?.inHouse) return no(CLOSED);
  const { count, error } = await s.db
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("reservation_id", s.ref.reservationId)
    .eq("origin", "guest_app")
    .in("status", ["open", "in_progress"]);
  if (error) throw error;
  if ((count ?? 0) >= MAX_OPEN) return no(SLOW);
  const r = await createGuestRequest(s.db, {
    stay: s.ref,
    settings: s.property.settings,
    key: p.data.key,
    details: p.data.details,
    origin: "guest_app",
    ref: `guest:${p.data.ref}`,
  });
  if (!r) return no("Ese pedido no está disponible. Escribile a recepción.");
  revalidatePath(`/g/${p.data.token}`);
  return { ok: true, message: "Listo, ya le avisamos al equipo." };
}

const Pulse = z.object({
  token: z.string().max(60),
  score: z.coerce.number().int().min(1).max(5),
  comment: z.string().max(600).default(""),
});

export async function guestPulseAction(fd: FormData): Promise<FormResult> {
  const p = Pulse.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Elegí un número del 1 al 5.");
  if (!rateLimit(`guest-pulse:${p.data.token}`, 6, 10 * 60_000))
    return no(SLOW);
  const s = await guestStay(p.data.token);
  if (!s?.inHouse) return no("Esto se responde durante la estadía.");
  await recordPulse(s.db, s.ref, {
    ...p.data,
    today: s.today,
    settings: s.property.settings,
    unitName: s.unitName,
  });
  readSoon(s.ref);
  revalidatePath(`/g/${p.data.token}`);
  return { ok: true };
}

const Order = z.object({
  token: z.string().max(60),
  offerId: z.uuid(),
  quantity: z.coerce.number().int().min(1).max(10).default(1),
  payment: z.enum(["folio", "mercadopago"]).default("folio"),
  note: z.string().max(400).default(""),
  ref: z.uuid(),
});

export async function orderOfferAction(fd: FormData): Promise<FormResult> {
  const p = Order.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Revisá el pedido y probá de nuevo.");
  if (!rateLimit(`guest-order:${p.data.token}`, 10, 10 * 60_000))
    return no(SLOW);
  const s = await guestStay(p.data.token);
  if (!s?.open) return no(ORDER_ERROR_TEXT.cerrada);
  const r = await placeOrder(s.db, offerStay(s), {
    ...p.data,
    ref: `guest:${p.data.ref}`,
    checkInTime: s.settings.check_in_time,
  });
  if (!r.ok) return no(ORDER_ERROR_TEXT[r.error]);
  if (p.data.payment === "mercadopago")
    // El pedido ya está en la cuenta: si el link falla, lo paga en recepción.
    await orderPaymentLink(s.db, r.orderId).catch((e: unknown) =>
      Sentry.captureException(e, { tags: { area: "conserje" } }),
    );
  revalidatePath(`/g/${p.data.token}`);
  return { ok: true };
}

/** La oferta destacada entró en pantalla. */
export async function seenOfferAction(
  token: string,
  offerId: string,
): Promise<void> {
  if (!z.uuid().safeParse(offerId).success) return;
  if (
    typeof token !== "string" ||
    !rateLimit(`guest-seen:${token}`, 30, 10 * 60_000)
  )
    return;
  const s = await guestStay(token);
  if (!s?.open) return;
  const stay = offerStay(s);
  const e = await eligibleOffers(s.db, stay, new Date());
  if (!e?.offers.some((o) => o.id === offerId)) return;
  await recordShown(s.db, stay, {
    offerId,
    window: e.window,
    segment: e.segment,
    channel: "guest_app",
  });
}

/** Pago de prueba de un pedido: solo con Mercado Pago simulado. */
export async function simulateOrderPaymentAction(
  fd: FormData,
): Promise<FormResult> {
  const p = z
    .object({ token: z.string().max(60), orderId: z.uuid() })
    .safeParse(Object.fromEntries(fd));
  const s = p.success ? await guestStay(p.data.token) : null;
  if (!p.success || !s) return no("No encontramos esa estadía.");
  const { data: o } = await s.db
    .from("orders")
    .select("id, total_cents, currency, mp_order_id")
    .eq("id", p.data.orderId)
    .eq("reservation_id", s.ref.reservationId)
    .maybeSingle();
  // Solo si ESE pedido se creó con el cobro simulado: uno real nunca se da por pagado acá.
  if (
    !o?.mp_order_id?.startsWith("MOCK-") ||
    (await mercadoPagoFor(s.db, s.ref.propertyId)).kind !== "mock"
  )
    return no("Este pago no es de prueba.");
  const r = await payOrder(s.db, {
    orderId: o.id,
    amountCents: Number(o.total_cents),
    currency: o.currency,
    paymentId: `mock-${o.id}`,
    simulated: true,
  });
  if (r.status === "rejected")
    return no("No se pudo registrar el pago. Avisá en recepción.");
  revalidatePath(`/g/${p.data.token}`);
  return { ok: true };
}

const Survey = z.object({
  token: z.string().max(60),
  // Vacío no es un cero.
  nps: z
    .string()
    .regex(/^(\d|10)$/)
    .transform(Number),
  best: z.string().max(1000).default(""),
  improve: z.string().max(1000).default(""),
});

export async function guestSurveyAction(fd: FormData): Promise<FormResult> {
  const p = Survey.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Elegí un número del 0 al 10.");
  if (!rateLimit(`guest-survey:${p.data.token}`, 6, 10 * 60_000))
    return no(SLOW);
  const s = await guestStay(p.data.token);
  if (!s || !surveyOpen(s.reservation, s.today))
    return no("Las preguntas se habilitan el día de tu salida.");
  const r = await saveSurvey(s.db, s.ref, p.data);
  if (!r.repeated) {
    if (r.detractor)
      await notifyManager(s.db, {
        orgId: s.ref.orgId,
        propertyId: s.ref.propertyId,
        conversationId: null,
        guestId: s.ref.guestId,
        kind: "task",
        managerPhone: botSettingsFrom(s.property.settings).manager_phone,
        text: `Un huésped que se fue${s.unitName ? ` de ${s.unitName}` : ""} puso ${p.data.nps} de 10 en la encuesta. Conviene llamarlo.`,
      });
    if (reviewLinkFor(satisfactionSettings(s.property.settings), p.data.nps))
      await trackReviewRequest(s.db, s.ref, "guest_app");
    readSoon(s.ref);
  }
  revalidatePath(`/g/${p.data.token}`, "layout");
  return { ok: true };
}
