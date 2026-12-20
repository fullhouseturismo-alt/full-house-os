// Procesa una notificación de Mercado Pago ya guardada en webhook_events. El cuerpo solo se usa
// como puntero (data.id de la orden): la orden se busca en nuestras cotizaciones por mp_order_id,
// se consulta a la API con el token de ESE alojamiento y se exige que su external_reference sea
// esa cotización. Recién ahí, si está pagada, corre el flujo de seña.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  settleDeposit,
  type DepositNotices,
  type DepositOutcome,
} from "@/domain/pms/deposit";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { SettleOutcome } from "@/domain/offers/order";
import { payOrder } from "../order-payment";
import { depositNotices } from "../deposit-notices";
import type { ClientOptions } from "./client";
import { appUrl, mercadoPagoFor } from "./index";
import { decimalToCents, MpWebhookBodySchema, type MpOrder } from "./types";

type Db = SupabaseClient<Database>;

/** Lo que se guarda en webhook_events.payload. */
export type StoredNotification = {
  query: { data_id: string | null; type: string | null };
  request_id: string | null;
  body: Json;
};

export function notificationFrom(
  url: URL,
  headers: Headers,
  body: unknown,
): StoredNotification & { dataId: string | null; type: string | null } {
  const parsed = MpWebhookBodySchema.safeParse(body);
  const b = parsed.success ? parsed.data : null;
  const dataId =
    url.searchParams.get("data.id") ??
    url.searchParams.get("id") ??
    (b?.data?.id != null ? String(b.data.id) : null);
  const type =
    url.searchParams.get("type") ??
    url.searchParams.get("topic") ??
    b?.type ??
    null;
  return {
    dataId,
    type,
    query: { data_id: dataId, type },
    request_id: headers.get("x-request-id"),
    body: (body ?? null) as Json,
  };
}

/** Id para webhook_events: el id de la notificación si viene; si no, recurso + acción + pedido. */
export function notificationExternalId(n: StoredNotification): string {
  const parsed = MpWebhookBodySchema.safeParse(n.body);
  const b = parsed.success ? parsed.data : null;
  if (b?.id != null) return `notif:${String(b.id)}`;
  return `${n.query.type ?? "unknown"}:${n.query.data_id ?? "-"}:${b?.action ?? "-"}:${n.request_id ?? "-"}`;
}

/** Pago acreditado de la orden, si lo hay. */
export function approvedPayment(order: MpOrder) {
  if (order.status !== "processed") return null;
  const p = (order.transactions?.payments ?? []).find(
    (x) =>
      x.status === "processed" &&
      (x.status_detail ?? "accredited") === "accredited",
  );
  if (!p) return null;
  const cents = decimalToCents(
    p.paid_amount ?? p.amount ?? order.total_paid_amount,
  );
  return { payment: p, amountCents: cents };
}

export type ProcessOutcome =
  | { status: "ignored"; reason: string }
  | { status: "pending"; orderStatus: string }
  | DepositOutcome
  | SettleOutcome;

export type ProcessDeps = ClientOptions & { notices?: DepositNotices };

export async function processMercadoPagoNotification(
  db: Db,
  n: StoredNotification,
  deps: ProcessDeps = {},
): Promise<ProcessOutcome> {
  const type = n.query.type;
  const dataId = n.query.data_id;
  if (type !== "order")
    return { status: "ignored", reason: `tipo ${type ?? "desconocido"}` };
  if (!dataId) return { status: "ignored", reason: "sin data.id" };

  const ids = [...new Set([dataId, dataId.toUpperCase()])];
  const find = () =>
    db.from("quotes").select("id, org_id, property_id, currency");
  // Si no es la orden actual, puede ser la de un link anterior de la misma reserva web.
  const quote =
    (await find().in("mp_order_id", ids).maybeSingle()).data ??
    (await find().overlaps("mp_past_order_ids", ids).maybeSingle()).data;
  if (!quote) return processOrderPayment(db, dataId, ids, deps);

  const gateway = await mercadoPagoFor(db, quote.property_id, deps);
  if (gateway.kind !== "real")
    return { status: "ignored", reason: "alojamiento en modo simulado" };
  const order = await gateway.getOrder(dataId);
  if (order.external_reference !== quote.id)
    return {
      status: "ignored",
      reason: "external_reference no coincide con la cotización",
    };

  const approved = approvedPayment(order);
  if (!approved) return { status: "pending", orderStatus: order.status };

  return settleDeposit(
    db,
    {
      quoteId: quote.id,
      provider: "mercadopago",
      providerPaymentId: approved.payment.id,
      amountCents: approved.amountCents,
      currency: (order.currency ?? "ARS") === "USD" ? "USD" : "ARS",
      paidAt: order.last_updated_date
        ? new Date(order.last_updated_date)
        : new Date(),
      methodDetail:
        [
          approved.payment.payment_method?.type,
          approved.payment.payment_method?.id,
        ]
          .filter(Boolean)
          .join(" ") || null,
      raw: order as unknown as Json,
      simulated: false,
      expectedOrgId: quote.org_id,
      expectedPropertyId: quote.property_id,
      appBaseUrl: appUrl(),
    },
    deps.notices ?? depositNotices(db),
  );
}

/** La orden no es de una seña: puede ser un pedido del conserje. Mismos controles que la seña. */
async function processOrderPayment(
  db: Db,
  dataId: string,
  ids: string[],
  deps: ProcessDeps,
): Promise<ProcessOutcome> {
  const { data: placed, error } = await db
    .from("orders")
    .select("id, property_id")
    .in("mp_order_id", ids)
    .maybeSingle();
  if (error) throw new Error(`pedido: ${error.message}`);
  if (!placed) return { status: "ignored", reason: "orden sin cotización" };
  const gateway = await mercadoPagoFor(db, placed.property_id, deps);
  if (gateway.kind !== "real")
    return { status: "ignored", reason: "alojamiento en modo simulado" };
  const order = await gateway.getOrder(dataId);
  if (order.external_reference !== placed.id)
    return {
      status: "ignored",
      reason: "external_reference no coincide con el pedido",
    };
  const approved = approvedPayment(order);
  if (!approved) return { status: "pending", orderStatus: order.status };
  return payOrder(db, {
    orderId: placed.id,
    amountCents: approved.amountCents,
    currency: (order.currency ?? "ARS") === "USD" ? "USD" : "ARS",
    paymentId: approved.payment.id,
    simulated: false,
  });
}

/** Procesa un evento guardado y deja la marca de procesado o el error (para reintentar). */
export async function processStoredMercadoPagoEvent(
  db: Db,
  eventId: string,
  deps: ProcessDeps = {},
): Promise<ProcessOutcome | null> {
  const { data: ev } = await db
    .from("webhook_events")
    .select("id, payload, processed_at")
    .eq("id", eventId)
    .eq("provider", "mercadopago")
    .maybeSingle();
  if (!ev || ev.processed_at) return null;
  try {
    const outcome = await processMercadoPagoNotification(
      db,
      ev.payload as unknown as StoredNotification,
      deps,
    );
    // "En curso" (otra notificación del mismo pago lo está procesando) se deja sin marcar para
    // que el reproceso lo mire de nuevo.
    if (outcome.status !== "in_progress")
      await db
        .from("webhook_events")
        .update({
          processed_at: new Date().toISOString(),
          error:
            outcome.status === "ignored"
              ? `Ignorado: ${outcome.reason}`
              : outcome.status === "rejected"
                ? `Rechazado: ${outcome.reason}`
                : null,
        })
        .eq("id", ev.id);
    return outcome;
  } catch (err) {
    await db
      .from("webhook_events")
      .update({
        error:
          err instanceof Error
            ? err.message.slice(0, 1000)
            : "Error desconocido",
      })
      .eq("id", ev.id);
    throw err;
  }
}
