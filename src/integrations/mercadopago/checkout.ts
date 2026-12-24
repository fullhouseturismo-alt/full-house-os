// Link de pago de la seña con Mercado Pago Checkout Pro (API de Orders). En modo real crea una
// orden con la seña como único ítem, external_reference = id de la cotización y vencimiento igual
// a la validez de la cotización (en una reserva web o del vendedor IA, a los 15 minutos que se guarda la fecha); guarda el link y el id de la orden en la cotización. En modo
// simulado el link es la página propia /r/pago/{quoteId}.
import type { SupabaseClient } from "@supabase/supabase-js";
import { activeHold } from "@/domain/pms/hold";
import type { Database } from "@/lib/supabase/database.types";
import type { ClientOptions } from "./client";
import { appUrl, mercadoPagoFor, mpMode } from "./index";
import { centsToDecimal, MercadoPagoError } from "./types";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export { appUrl } from "./index";

/** true si los links de seña son simulados (MP_MODE=mock o sin definir). */
export function isMercadoPagoMock(): boolean {
  return mpMode() === "mock";
}

/** El botón "pagar de prueba" existe solo en alojamientos de demostración: nunca en un hotel real. */
export function canSimulatePayment(isDemo: boolean | undefined): boolean {
  return isDemo === true && isMercadoPagoMock();
}

export type PaymentLink = {
  url: string;
  expiresAt: string;
  simulated: boolean;
};

/** Página propia de la seña: resume la reserva, lleva a Mercado Pago y avisa si el link venció. */
export const depositPageUrl = (quoteId: string) =>
  `${appUrl()}/r/pago/${quoteId}`;

/**
 * Crea (o reutiliza) el link de seña de una cotización vigente. En una reserva web o del vendedor
 * IA el link vale lo mismo que la fecha guardada: sin fecha guardada no hay link.
 */
export async function createDepositLink(
  raw: Db,
  quoteId: string,
  opts: ClientOptions = {},
): Promise<PaymentLink | null> {
  const db = strictReads(raw);
  const { data: quote } = await db
    .from("quotes")
    .select(
      "id, property_id, valid_until, payment_link, payment_link_expires_at, mp_order_id, mp_past_order_ids, status, deposit_cents, currency, items, created_by_type, properties(name, slug)",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote || quote.status === "paid" || quote.status === "expired")
    return null;
  const web = quote.created_by_type === "web";
  const holds = web || quote.created_by_type === "ai";
  const expiresAt = holds
    ? (await activeHold(db, quote.id))?.expiresAt
    : (quote.valid_until ??
      new Date(Date.now() + 48 * 3_600_000).toISOString());
  if (!expiresAt) return null;
  if (new Date(expiresAt).getTime() <= Date.now()) return null;

  const gateway = await mercadoPagoFor(db, quote.property_id, opts);
  const simulated = gateway.kind === "mock";
  const storedIsMock =
    !quote.mp_order_id || quote.mp_order_id.startsWith("MOCK-");
  const sameHold =
    !holds ||
    (!!quote.payment_link_expires_at &&
      Date.parse(quote.payment_link_expires_at) === Date.parse(expiresAt));
  if (quote.payment_link && storedIsMock === simulated && sameHold)
    return { url: quote.payment_link, expiresAt, simulated };

  const deposit = Number(quote.deposit_cents);
  if (deposit <= 0) throw new MercadoPagoError("La cotización no tiene seña");
  if (!simulated && quote.currency !== "ARS")
    throw new MercadoPagoError(
      "Mercado Pago cobra en pesos: para señas en dólares ofrecé transferencia",
    );

  const items = (quote.items ?? {}) as Record<string, unknown>;
  const hotel = quote.properties?.name ?? "Alojamiento";
  const dates =
    typeof items.check_in === "string" && typeof items.check_out === "string"
      ? ` ${items.check_in} al ${items.check_out}`
      : "";
  const back =
    web && quote.properties
      ? `${appUrl()}/r/${quote.properties.slug}/reserva/${quote.id}`
      : `${appUrl()}/r/pago/${quote.id}`;
  const order = await gateway.createOrder({
    externalReference: quote.id,
    title: `Seña ${hotel}${dates}`,
    description: `Seña de la reserva en ${hotel}${dates}`,
    amount: centsToDecimal(deposit),
    expiresAt: new Date(expiresAt),
    successUrl: `${back}?estado=aprobado`,
    failureUrl: `${back}?estado=rechazado`,
    pendingUrl: `${back}?estado=pendiente`,
    idempotencySeed: `deposit:${quote.id}:${deposit}${holds ? `:${Date.parse(expiresAt)}` : ""}`,
  });
  const url = order.checkout_url;
  if (!url)
    throw new MercadoPagoError("Mercado Pago no devolvió el link de pago");
  await db
    .from("quotes")
    .update({
      payment_link: url,
      payment_link_expires_at: expiresAt,
      mp_order_id: order.id,
      // Un pago que entra tarde por un link anterior se tiene que reconocer igual.
      mp_past_order_ids: [
        ...new Set([...quote.mp_past_order_ids, quote.mp_order_id ?? ""]),
      ].filter((o) => o && o !== order.id),
    })
    .eq("id", quote.id);
  return { url, expiresAt, simulated };
}
