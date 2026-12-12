// Ciclo de vida de una cotización después de enviada: se paga la seña (paid + paid_at + evento
// deposit_paid) o vence (expired + expired_at + evento quote_expired). En los dos casos se cancelan
// los seguimientos pendientes.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { cancelFollowups } from "./followups";

type Db = SupabaseClient<Database>;

export type PaidResult =
  | { ok: true; quoteId: string; afterFollowup: boolean }
  | { ok: false; reason: "not_found" | "not_payable" };

/**
 * Registra la seña pagada. `simulated` marca el pago de prueba (Mercado Pago simulado): el evento
 * queda como HIPÓTESIS porque ningún registro externo lo prueba.
 */
export async function markQuotePaid(
  db: Db,
  quoteId: string,
  opts: {
    simulated: boolean;
    paidAt?: Date;
    /** Estados desde los que se acepta el pago (el webhook también acepta una vencida). */
    fromStatuses?: string[];
    /** Pago que la respalda (payments.id) y medio, para el evento. */
    paymentId?: string;
    provider?: string;
  },
): Promise<PaidResult> {
  const paidAt = (opts.paidAt ?? new Date()).toISOString();
  const { data: q } = await db
    .from("quotes")
    .update({ status: "paid", paid_at: paidAt })
    .eq("id", quoteId)
    .in("status", opts.fromStatuses ?? ["sent", "accepted"])
    .select(
      "id, org_id, property_id, guest_id, opportunity_id, deposit_cents, currency",
    )
    .maybeSingle();
  if (!q) {
    const { data: exists } = await db
      .from("quotes")
      .select("id")
      .eq("id", quoteId)
      .maybeSingle();
    return { ok: false, reason: exists ? "not_payable" : "not_found" };
  }
  const { count } = await db
    .from("quote_followups")
    .select("id", { count: "exact", head: true })
    .eq("quote_id", quoteId)
    .eq("status", "sent")
    .lt("sent_at", paidAt);
  const afterFollowup = (count ?? 0) > 0;
  await track(db, {
    orgId: q.org_id,
    propertyId: q.property_id,
    guestId: q.guest_id,
    name: "deposit_paid",
    dedupKey: `deposit:${q.id}`,
    source: "system",
    occurredAt: paidAt,
    valueCents: Number(q.deposit_cents),
    currency: q.currency === "USD" ? "USD" : "ARS",
    confidence: opts.simulated ? "hypothesis" : "verified",
    properties: {
      quote_id: q.id,
      opportunity_id: q.opportunity_id ?? undefined,
      simulated: opts.simulated,
      after_followup: afterFollowup,
      payment_id: opts.paymentId,
      provider: opts.provider,
    },
  });
  await cancelFollowups(db, { quoteId: q.id, reason: "paid" });
  return { ok: true, quoteId: q.id, afterFollowup };
}

/** Vence las cotizaciones enviadas cuya validez ya pasó. Devuelve cuántas venció. */
export async function expireDueQuotes(
  db: Db,
  now: Date = new Date(),
  opts: { propertyId?: string; limit?: number } = {},
): Promise<number> {
  let query = db
    .from("quotes")
    .select("id")
    .eq("status", "sent")
    .is("paid_at", null)
    .lt("valid_until", now.toISOString())
    .order("valid_until")
    .limit(opts.limit ?? 200);
  if (opts.propertyId) query = query.eq("property_id", opts.propertyId);
  const { data: due } = await query;
  let done = 0;
  for (const { id } of due ?? []) {
    const { data: q } = await db
      .from("quotes")
      .update({ status: "expired", expired_at: now.toISOString() })
      .eq("id", id)
      .eq("status", "sent")
      .select(
        "id, org_id, property_id, guest_id, total_cents, currency, opportunity_id",
      )
      .maybeSingle();
    if (!q) continue;
    done++;
    await track(db, {
      orgId: q.org_id,
      propertyId: q.property_id,
      guestId: q.guest_id,
      name: "quote_expired",
      dedupKey: `quote_expired:${q.id}`,
      source: "system",
      occurredAt: now.toISOString(),
      valueCents: Number(q.total_cents),
      currency: q.currency === "USD" ? "USD" : "ARS",
      properties: {
        quote_id: q.id,
        opportunity_id: q.opportunity_id ?? undefined,
      },
    });
    await cancelFollowups(db, { quoteId: q.id, reason: "quote_expired" });
  }
  return done;
}
