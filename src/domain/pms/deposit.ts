// Flujo de seña: un solo camino para Mercado Pago (real o simulado) y transferencias confirmadas
// por una persona. Registra el pago (único por id del proveedor, así un aviso repetido no duplica),
// vuelve a pasar por el candado (createReservation) y, si hay lugar, confirma la reserva, cuenta,
// cotización, oportunidad, eventos, conversiones y avisos. Si no hay lugar, no confirma: guarda el
// pago, crea tarea urgente y alerta, y le escribe al huésped con cuidado.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { bookExtras, extrasTotal, readExtras } from "@/domain/booking-engine/confirm";
import { track } from "@/domain/events/track";
import { stageChange } from "@/domain/sales/stage";
import { markQuotePaid } from "@/domain/sales/quotes";
import type { Database, Json } from "@/lib/supabase/database.types";
import {
  confirmReservation,
  createReservation,
  type InventoryError,
} from "./inventory";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;
type Channel = Database["public"]["Enums"]["booking_channel"];
type ConvChannel = Database["public"]["Enums"]["channel"];

/** Avisos que dispara el flujo. Se inyectan para que el dominio no llame APIs directo. */
export type DepositNotices = {
  guest: (n: {
    orgId: string;
    conversationId: string;
    text: string;
  }) => Promise<{ sent: boolean; reason?: string }>;
  manager: (n: {
    orgId: string;
    propertyId: string;
    conversationId: string | null;
    guestId: string | null;
    kind: "deposit" | "overbooking";
    text: string;
  }) => Promise<void>;
  /** Reserva hecha en la web: no hay conversación, el aviso va por email en el idioma del huésped. */
  booking?: (n: {
    quoteId: string;
    kind: "confirmed" | "no_room";
    amountCents: number;
    guestLink: string | null;
  }) => Promise<{ sent: boolean }>;
};

export type DepositInput = {
  quoteId: string;
  provider: "mercadopago" | "transfer";
  /** Id del pago en el proveedor (o una clave propia para transferencias y simulados). Único. */
  providerPaymentId: string;
  amountCents: number;
  currency: "ARS" | "USD";
  paidAt?: Date;
  methodDetail?: string | null;
  raw?: Json;
  /** Pago de prueba sin registro externo: eventos HIPÓTESIS y sin conversiones. */
  simulated: boolean;
  /** Persona que confirmó (transferencias). */
  confirmedBy?: string | null;
  /** Si viene, la cotización tiene que ser de esta organización. */
  expectedOrgId?: string;
  /** Si viene, la cotización tiene que ser de este alojamiento. */
  expectedPropertyId?: string;
  /** Base para el link del huésped (https://app). */
  appBaseUrl: string;
};

export type DepositOutcome =
  | {
      status: "confirmed";
      paymentId: string;
      reservationId: string;
      guestToken: string;
      guestNotified: boolean;
    }
  | {
      status: "no_room";
      paymentId: string;
      taskId: string | null;
      error: InventoryError;
    }
  | { status: "duplicate"; paymentId: string }
  | { status: "in_progress"; paymentId: string }
  | {
      status: "rejected";
      reason:
        | "quote_not_found"
        | "other_tenant"
        | "currency_mismatch"
        | "invalid_amount"
        | "bad_quote"
        | "payment_reused";
    };

const QuoteItems = z
  .object({
    unit_type_id: z.uuid(),
    unit_type: z.string().nullish(),
    rate_plan_id: z.uuid().nullish(),
    check_in: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    check_out: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    adults: z.number().int().min(0).nullish(),
    children: z.number().int().min(0).nullish(),
    children_ages: z.array(z.number().int()).nullish(),
    special_requests: z.string().nullish(),
  })
  .loose();

/** Visita que originó la reserva web: une la venta con su anuncio. */
const Visit = z
  .object({
    anonymous_id: z.string().nullish(),
    utm: z.record(z.string(), z.string()).catch({}),
    click_ids: z.record(z.string(), z.string()).catch({}),
  })
  .catch({ utm: {}, click_ids: {} });

const CHANNEL_BY_CONVERSATION: Record<ConvChannel, Channel> = {
  whatsapp: "direct_whatsapp",
  instagram: "direct_instagram",
  webchat: "direct_web",
  email: "direct_email",
  phone: "direct_phone",
};

/** Canal de la reserva según dónde se vendió. Sin conversación: motor de reservas web. */
export function channelFor(
  conversationChannel: ConvChannel | null | undefined,
): Channel {
  return conversationChannel
    ? CHANNEL_BY_CONVERSATION[conversationChannel]
    : "direct_web";
}

const STALE_CLAIM_MS = 2 * 60_000;

function money(cents: number, currency: "ARS" | "USD"): string {
  const n = new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2,
  });
  return n.format(cents / 100);
}

function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

async function loadQuote(raw: Db, quoteId: string) {
  const db = strictReads(raw);
  const { data } = await db
    .from("quotes")
    .select(
      "id, org_id, property_id, guest_id, opportunity_id, status, items, total_cents, deposit_cents, currency, created_by_type, extras, attribution, properties(name), guests(first_name, display_name), opportunities(id, stage, qualified_at, quoted_at, conversation_id, conversations(id, channel))",
    )
    .eq("id", quoteId)
    .maybeSingle();
  return data;
}

type LoadedQuote = NonNullable<Awaited<ReturnType<typeof loadQuote>>>;

/** Registra el pago. Si ya existía, dice si ya se procesó, si está en curso o si hay que retomarlo. */
async function claimPayment(
  raw: Db,
  q: LoadedQuote,
  input: DepositInput,
): Promise<
  | { kind: "new" | "resume"; paymentId: string }
  | { kind: "duplicate" | "in_progress"; paymentId: string }
  | { kind: "reused" }
> {
  const db = strictReads(raw);
  const { data, error } = await db
    .from("payments")
    .insert({
      org_id: q.org_id,
      property_id: q.property_id,
      quote_id: q.id,
      provider: input.provider,
      provider_payment_id: input.providerPaymentId,
      amount_cents: input.amountCents,
      currency: input.currency,
      status: "approved",
      paid_at: (input.paidAt ?? new Date()).toISOString(),
      method_detail: input.methodDetail ?? null,
      raw: input.raw ?? null,
    })
    .select("id")
    .single();
  if (data) return { kind: "new", paymentId: data.id };
  if (error?.code !== "23505")
    throw error ?? new Error("No se pudo registrar el pago");

  const { data: existing } = await db
    .from("payments")
    .select("id, quote_id, reservation_id, created_at")
    .eq("provider_payment_id", input.providerPaymentId)
    .single();
  if (!existing || existing.quote_id !== q.id) return { kind: "reused" };
  if (existing.reservation_id)
    return { kind: "duplicate", paymentId: existing.id };
  const { count } = await db
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("source_ref", `payment:${existing.id}`);
  if ((count ?? 0) > 0) return { kind: "duplicate", paymentId: existing.id };
  if (Date.now() - new Date(existing.created_at).getTime() < STALE_CLAIM_MS)
    return { kind: "in_progress", paymentId: existing.id };
  return { kind: "resume", paymentId: existing.id };
}

/** Cuenta (folio) principal de la reserva, o una suelta para el pago si no hubo reserva. */
async function postPaymentToFolio(
  db: Db,
  q: LoadedQuote,
  input: DepositInput,
  paymentId: string,
  reservationId: string | null,
): Promise<string> {
  let folioId: string | null = null;
  if (reservationId) {
    const { data } = await db
      .from("folios")
      .select("id")
      .eq("reservation_id", reservationId)
      .eq("kind", "main")
      .maybeSingle();
    folioId = data?.id ?? null;
  }
  if (!folioId) {
    const { data, error } = await db
      .from("folios")
      .insert({
        org_id: q.org_id,
        property_id: q.property_id,
        reservation_id: reservationId,
        guest_id: q.guest_id,
        currency: input.currency,
      })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("No se pudo abrir la cuenta");
    folioId = data.id;
  }
  const ref = `payment:${paymentId}`;
  const { count } = await db
    .from("folio_items")
    .select("id", { count: "exact", head: true })
    .eq("folio_id", folioId)
    .eq("source_ref", ref);
  if (!count) {
    await db.from("folio_items").insert({
      org_id: q.org_id,
      folio_id: folioId,
      kind: "payment",
      description:
        input.provider === "transfer"
          ? "Seña por transferencia"
          : "Seña por Mercado Pago",
      unit_price_cents: -input.amountCents,
      amount_cents: -input.amountCents,
      source_ref: ref,
      created_by: input.confirmedBy ?? null,
    });
  }
  await db.from("payments").update({ folio_id: folioId }).eq("id", paymentId);
  return folioId;
}

/** Reserva para la cotización: confirma la tentativa si existe; si no, la crea por el candado. */
async function reserve(
  raw: Db,
  q: LoadedQuote,
  items: z.infer<typeof QuoteItems>,
  input: DepositInput,
  channel: Channel,
): Promise<
  { ok: true; reservationId: string } | { ok: false; error: InventoryError }
> {
  const db = strictReads(raw);
  const actor = {
    userId: input.confirmedBy ?? null,
    source: "payment" as const,
  };
  const { data: existing } = await db
    .from("reservations")
    .select("id")
    .eq("quote_id", q.id)
    .in("status", ["tentative", "confirmed", "checked_in"])
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (existing) {
    const r = await confirmReservation(db, existing.id, actor);
    if (!r.ok) return { ok: false, error: r.error };
    return { ok: true, reservationId: existing.id };
  }
  const created = await createReservation(
    db,
    {
      propertyId: q.property_id,
      unitTypeId: items.unit_type_id,
      checkIn: items.check_in,
      checkOut: items.check_out,
      channel,
      status: "confirmed",
      guestId: q.guest_id,
      opportunityId: q.opportunity_id,
      quoteId: q.id,
      ratePlanId: items.rate_plan_id ?? null,
      adults: items.adults ?? 2,
      children: items.children ?? 0,
      childrenAges: items.children_ages?.length ? items.children_ages : null,
      totalCents: Number(q.total_cents),
      specialRequests: items.special_requests ?? null,
      // El pago se suma después, por un solo camino: apply_quote_payment.
      paidCents: 0,
      currency: q.currency === "USD" ? "USD" : "ARS",
    },
    actor,
  );
  if (!created.ok) return { ok: false, error: created.error };
  return { ok: true, reservationId: created.value.reservationId };
}

/** Conversión de compra hacia Meta (la despacha dispatch-outbox). Sin datos personales acá. */
async function enqueueConversion(
  db: Db,
  q: LoadedQuote,
  input: DepositInput,
  reservationId: string,
  conversationId: string | null,
  convChannel: ConvChannel | null,
) {
  const messaging = convChannel === "whatsapp" || convChannel === "instagram";
  await db.from("outbox").upsert(
    {
      org_id: q.org_id,
      kind: messaging ? "meta_capi_messaging" : "meta_capi_web",
      dedup_key: `capi:deposit:${q.id}`,
      payload: {
        event_name: "Purchase",
        event_id: `deposit:${q.id}`,
        property_id: q.property_id,
        guest_id: q.guest_id,
        reservation_id: reservationId,
        quote_id: q.id,
        conversation_id: conversationId,
        action_source: messaging ? "business_messaging" : "website",
        messaging_channel: messaging ? convChannel : null,
        value_cents: input.amountCents,
        reservation_total_cents: Number(q.total_cents) + extrasTotal(q.extras),
        currency: input.currency,
        event_time: (input.paidAt ?? new Date()).toISOString(),
      } as NonNullable<Json>,
    },
    { onConflict: "dedup_key", ignoreDuplicates: true },
  );
}

export async function settleDeposit(
  db: Db,
  input: DepositInput,
  notices: DepositNotices,
): Promise<DepositOutcome> {
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0)
    return { status: "rejected", reason: "invalid_amount" };
  const q = await loadQuote(db, input.quoteId);
  if (!q) return { status: "rejected", reason: "quote_not_found" };
  if (
    (input.expectedOrgId && q.org_id !== input.expectedOrgId) ||
    (input.expectedPropertyId && q.property_id !== input.expectedPropertyId)
  )
    return { status: "rejected", reason: "other_tenant" };
  if (q.currency !== input.currency)
    return { status: "rejected", reason: "currency_mismatch" };
  const items = QuoteItems.safeParse(q.items);
  if (!items.success) return { status: "rejected", reason: "bad_quote" };

  const claim = await claimPayment(db, q, input);
  if (claim.kind === "reused")
    return { status: "rejected", reason: "payment_reused" };
  if (claim.kind === "duplicate" || claim.kind === "in_progress")
    return { status: claim.kind, paymentId: claim.paymentId };
  const paymentId = claim.paymentId;

  const opp = q.opportunities;
  const conversation = opp?.conversations ?? null;
  const conversationId = conversation?.id ?? opp?.conversation_id ?? null;
  const convChannel = conversation?.channel ?? null;
  const channel = channelFor(convChannel);
  const paidAt = input.paidAt ?? new Date();
  const confidence = input.simulated ? "hypothesis" : "verified";
  const currency = input.currency;
  const hotel = q.properties?.name ?? "el alojamiento";
  const guestName = q.guests?.first_name ?? q.guests?.display_name ?? null;
  const stay = `${items.data.unit_type ?? "tu unidad"}, del ${shortDate(items.data.check_in)} al ${shortDate(items.data.check_out)}`;
  const amountText = money(input.amountCents, currency);
  const web = q.created_by_type === "web";
  const visit = web ? Visit.parse(q.attribution) : null;

  // Pagó: la cotización queda paga (con o sin lugar) y se cortan los seguimientos.
  await markQuotePaid(db, q.id, {
    simulated: input.simulated,
    paidAt,
    fromStatuses: ["draft", "sent", "accepted", "expired"],
    paymentId,
    provider: input.provider,
  });

  const reserved = await reserve(db, q, items.data, input, channel);

  if (!reserved.ok) {
    await postPaymentToFolio(db, q, input, paymentId, null);
    const { data: task } = await db
      .from("tasks")
      .insert({
        org_id: q.org_id,
        property_id: q.property_id,
        type: "overbooking",
        priority: "urgent",
        origin: "system",
        source_ref: `payment:${paymentId}`,
        title: `Seña cobrada sin lugar: ${guestName ?? "huésped"} (${stay})`,
        details: `Entró una seña de ${amountText} pero el candado no dejó confirmar (${reserved.error}). Buscá unidad alternativa o reubicá, y escribile al huésped. La reserva NO está confirmada.`,
        due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      })
      .select("id")
      .single();
    await db.from("overbooking_alerts").insert({
      org_id: q.org_id,
      property_id: q.property_id,
      notes: `Seña ${paymentId} de la cotización ${q.id} sin lugar (${reserved.error}).`,
    });
    await track(db, {
      orgId: q.org_id,
      propertyId: q.property_id,
      guestId: q.guest_id,
      name: "overbooking_alert",
      dedupKey: `overbooking:payment:${paymentId}`,
      source: "system",
      confidence,
      valueCents: input.amountCents,
      currency,
      properties: {
        quote_id: q.id,
        payment_id: paymentId,
        error: reserved.error,
        task_id: task?.id,
      },
    });
    await notices.manager({
      orgId: q.org_id,
      propertyId: q.property_id,
      conversationId,
      guestId: q.guest_id,
      kind: "overbooking",
      text: `URGENTE: ${guestName ?? "Un huésped"} pagó la seña (${amountText}) para ${stay} y ya no hay lugar. La reserva no se confirmó. Revisá la tarea en el panel y escribile.`,
    });
    if (web)
      await notices.booking?.({
        quoteId: q.id,
        kind: "no_room",
        amountCents: input.amountCents,
        guestLink: null,
      });
    if (conversationId)
      await notices.guest({
        orgId: q.org_id,
        conversationId,
        text: `${guestName ? `${guestName}, r` : "R"}ecibimos tu seña de ${amountText}, gracias. Estamos revisando la disponibilidad final para ${stay} y alguien del equipo de ${hotel} te escribe enseguida para confirmarte todo. Tu pago está registrado.`,
      });
    return {
      status: "no_room",
      paymentId,
      taskId: task?.id ?? null,
      error: reserved.error,
    };
  }

  const reservationId = reserved.reservationId;
  // Une el pago con la reserva y lo suma una sola vez, sin pisar lo cobrado en el mostrador.
  const { error: applyError } = await db.rpc("apply_quote_payment", {
    p_payment_id: paymentId,
    p_reservation_id: reservationId,
  });
  if (applyError) throw applyError;
  await postPaymentToFolio(db, q, input, paymentId, reservationId);
  if (web)
    // La reserva ya está confirmada y cobrada: si fallan los extras, se avisa y se sigue.
    await bookExtras(db, q, reservationId, items.data.check_in, guestName).catch(
      async (err: unknown) => {
        console.error("extras de la reserva web", q.id, err);
        await db.from("tasks").insert({
          org_id: q.org_id,
          property_id: q.property_id,
          reservation_id: reservationId,
          type: "request",
          priority: "high",
          origin: "system",
          title: `Cargar a mano los extras de ${guestName ?? "un huésped"}`,
          details: `Reservó por la web y los extras no se cargaron en su cuenta: ${readExtras(q.extras)
            .map((e) => `${e.quantity} x ${e.name}`)
            .join(", ")}.`,
        });
      },
    );
  const { data: res } = await db
    .from("reservations")
    .select("guest_token")
    .eq("id", reservationId)
    .single();
  const guestToken = res?.guest_token ?? "";

  if (opp && opp.stage !== "confirmed") {
    const change = stageChange(opp, "confirmed", null, paidAt);
    if (change.ok)
      await db.from("opportunities").update(change.patch).eq("id", opp.id);
  }

  await track(db, {
    orgId: q.org_id,
    propertyId: q.property_id,
    guestId: q.guest_id,
    name: "reservation_confirmed",
    dedupKey: `reservation_confirmed:${reservationId}`,
    anonymousId: visit?.anonymous_id,
    utm: visit?.utm,
    clickIds: visit?.click_ids,
    source: "system",
    channel,
    occurredAt: paidAt.toISOString(),
    confidence,
    valueCents: Number(q.total_cents),
    currency,
    properties: {
      reservation_id: reservationId,
      quote_id: q.id,
      payment_id: paymentId,
      opportunity_id: q.opportunity_id ?? undefined,
      provider: input.provider,
      simulated: input.simulated,
    },
  });

  if (!input.simulated)
    await enqueueConversion(
      db,
      q,
      input,
      reservationId,
      conversationId,
      convChannel,
    );

  const guestLink = `${input.appBaseUrl.replace(/\/$/, "")}/g/${guestToken}`;
  let guestNotified = false;
  if (conversationId) {
    const sent = await notices.guest({
      orgId: q.org_id,
      conversationId,
      text: `¡Listo${guestName ? `, ${guestName}` : ""}! Recibimos tu seña de ${amountText} y tu reserva en ${hotel} quedó confirmada: ${stay}. Acá tenés todo lo de tu estadía: ${guestLink}`,
    });
    guestNotified = sent.sent;
  }
  if (web)
    guestNotified =
      (
        await notices.booking?.({
          quoteId: q.id,
          kind: "confirmed",
          amountCents: input.amountCents,
          guestLink,
        })
      )?.sent ?? false;
  await notices.manager({
    orgId: q.org_id,
    propertyId: q.property_id,
    conversationId,
    guestId: q.guest_id,
    kind: "deposit",
    text: `Reserva confirmada${web ? " por la web" : ""}: ${guestName ?? "huésped"}, ${stay}. Seña ${amountText} por ${input.provider === "transfer" ? "transferencia" : "Mercado Pago"}${input.simulated ? " (pago de prueba)" : ""}.`,
  });

  return {
    status: "confirmed",
    paymentId,
    reservationId,
    guestToken,
    guestNotified,
  };
}

/**
 * Transferencia validada por una persona del hotel: registra el pago (una por cotización) y corre
 * el mismo flujo de seña. El permiso (owner, manager o recepción) se chequea antes de llamar.
 */
export async function confirmTransfer(
  db: Db,
  input: {
    quoteId: string;
    orgId: string;
    amountCents: number;
    userId: string;
    userLabel?: string;
    appBaseUrl: string;
  },
  notices: DepositNotices,
): Promise<DepositOutcome> {
  const { data: q } = await db
    .from("quotes")
    .select("currency")
    .eq("id", input.quoteId)
    .eq("org_id", input.orgId)
    .maybeSingle();
  if (!q) return { status: "rejected", reason: "quote_not_found" };
  return settleDeposit(
    db,
    {
      quoteId: input.quoteId,
      provider: "transfer",
      providerPaymentId: `transfer-${input.quoteId}`,
      amountCents: input.amountCents,
      currency: q.currency === "USD" ? "USD" : "ARS",
      methodDetail: `Transferencia confirmada por ${input.userLabel ?? input.userId}`,
      simulated: false,
      confirmedBy: input.userId,
      expectedOrgId: input.orgId,
      appBaseUrl: input.appBaseUrl,
    },
    notices,
  );
}
