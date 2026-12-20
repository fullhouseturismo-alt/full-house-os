// Pago de un pedido del conserje con Mercado Pago: crea el link y, cuando se acredita, lo registra en la
// cuenta. Si el pago no se puede registrar solo (por ejemplo, ya había pagado todo en recepción), se le
// avisa al encargado: ninguna plata queda sin dueño.
import type { SupabaseClient } from "@supabase/supabase-js";
import { settleOrder, type SettleOutcome } from "@/domain/offers/order";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { appUrl, mercadoPagoFor } from "./mercadopago";
import { centsToDecimal } from "./mercadopago/types";
import { notifyManager } from "./notify-manager";

type Db = SupabaseClient<Database>;
const DAY = 86_400_000;

/** Link para pagar el pedido. null: este alojamiento no puede cobrarlo así (queda en la cuenta). */
export async function orderPaymentLink(
  db: Db,
  orderId: string,
): Promise<{ url: string; simulated: boolean } | null> {
  const { data: o, error } = await db
    .from("orders")
    .select(
      "id, property_id, items, total_cents, currency, status, payment, paid_at, payment_link, mp_order_id, properties(name), reservations(guest_token)",
    )
    .eq("id", orderId)
    .single();
  if (error) throw new Error(`link del pedido: ${error.message}`);
  if (
    o.payment !== "mercadopago" ||
    o.paid_at ||
    o.status === "cancelled" ||
    !o.reservations?.guest_token
  )
    return null;
  if (o.payment_link)
    return {
      url: o.payment_link,
      simulated: o.mp_order_id?.startsWith("MOCK-") ?? false,
    };
  const gateway = await mercadoPagoFor(db, o.property_id);
  const simulated = gateway.kind === "mock";
  if (!simulated && o.currency !== "ARS") return null;
  const back = `${appUrl()}/g/${o.reservations.guest_token}`;
  const hotel = o.properties?.name ?? "Alojamiento";
  const name = (o.items as { name?: string }[])[0]?.name ?? "Pedido";
  const order = await gateway.createOrder({
    externalReference: o.id,
    title: `${name}, ${hotel}`,
    description: `Pedido en ${hotel}: ${name}`,
    amount: centsToDecimal(Number(o.total_cents)),
    expiresAt: new Date(Date.now() + 7 * DAY),
    successUrl: `${back}?pago=aprobado`,
    failureUrl: `${back}?pago=rechazado`,
    pendingUrl: `${back}?pago=pendiente`,
    idempotencySeed: `order:${o.id}`,
  });
  // El pago de prueba se hace en el mismo conserje: no hay a dónde ir.
  const url = simulated ? back : order.checkout_url;
  if (!url) return null;
  const { error: e } = await db
    .from("orders")
    .update({ payment_link: url, mp_order_id: order.id })
    .eq("id", o.id);
  if (e) throw new Error(`link del pedido: ${e.message}`);
  return { url, simulated };
}

export async function payOrder(
  db: Db,
  p: Parameters<typeof settleOrder>[1],
): Promise<SettleOutcome> {
  const r = await settleOrder(db, p);
  if (r.status !== "rejected") return r;
  const { data: o } = await db
    .from("orders")
    .select(
      "org_id, property_id, guest_id, items, guests(display_name), properties(settings)",
    )
    .eq("id", p.orderId)
    .single();
  if (o)
    await notifyManager(db, {
      orgId: o.org_id,
      propertyId: o.property_id,
      conversationId: null,
      guestId: o.guest_id,
      kind: "task",
      managerPhone: botSettingsFrom(o.properties?.settings).manager_phone,
      text: `Entró un pago de Mercado Pago (${p.paymentId}) por un pedido de ${o.guests?.display_name ?? "un huésped"} y no se pudo registrar en la cuenta. Revisalo: puede que haya que devolverlo.`,
    });
  return r;
}
