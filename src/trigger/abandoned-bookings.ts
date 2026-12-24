// Reservas web sin terminar: 2 horas después sale un solo recordatorio, pasando por el motor de
// contacto. Por email; por WhatsApp solo si la persona lo aceptó y tiene una charla abierta. No sale
// si ya pagó, si reservó por otro lado, si la fecha se ocupó o si ya le mandamos uno esta semana.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { previewQuote } from "@/domain/booking/load";
import { WEB_CHANNEL } from "@/domain/booking-engine/search";
import { langFrom } from "@/domain/booking-engine/settings";
import { TEXTS } from "@/domain/booking-engine/texts";
import { activeHold } from "@/domain/pms/hold";
import { markContact, requestContact, type ContactChannel } from "@/domain/contact";
import { track } from "@/domain/events/track";
import { cancelFollowups } from "@/domain/sales/followups";
import { sendToConversation } from "@/integrations/channels";
import { appUrl } from "@/integrations/mercadopago";
import { sendBookingEmail } from "@/integrations/web-booking-emails";
import { toLocalDateString } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;
export type AbandonedOutcome = "sent" | "rescheduled" | "skipped" | "cancelled" | "failed";

const Items = z.looseObject({
  unit_type_id: z.string(),
  unit_type: z.string().nullish(),
  rate_plan_id: z.string().nullish(),
  check_in: z.string(),
  check_out: z.string(),
  adults: z.number(),
  children: z.number(),
  children_ages: z.array(z.number()).nullish(),
  contact: z.object({ first_name: z.string() }).nullish(),
});

const SELECT =
  "id, org_id, property_id, quote_id, guest_id, due_at, quotes(status, created_at, valid_until, total_cents, currency, language, items), properties(name, slug, timezone)";

async function load(db: Db, now: Date, opts: { propertyId?: string; followupId?: string }) {
  let q = db
    .from("quote_followups")
    .select(SELECT)
    .eq("step", "web_2h")
    .eq("status", "scheduled")
    .order("due_at")
    .limit(50);
  if (opts.propertyId) q = q.eq("property_id", opts.propertyId);
  q = opts.followupId ? q.eq("id", opts.followupId) : q.lte("due_at", now.toISOString());
  const { data, error } = await q;
  if (error) throw new Error(`reservas web sin terminar: ${error.message}`);
  // Los de la web siempre tienen cotización.
  return data.flatMap((f) => (f.quote_id ? [{ ...f, quote_id: f.quote_id }] : []));
}
type Row = Awaited<ReturnType<typeof load>>[number];

async function remind(db: Db, f: Row, now: Date, forced = false): Promise<AbandonedOutcome> {
  const set = async (patch: Database["public"]["Tables"]["quote_followups"]["Update"]) => {
    const { error } = await db.from("quote_followups").update(patch).eq("id", f.id);
    if (error) throw new Error(`recordatorio ${f.id}: ${error.message}`);
  };
  const skip = async (reason: string, logId: string | null = null) => {
    await set({ status: "skipped", skip_reason: reason, contact_log_id: logId });
    return "skipped" as const;
  };
  const q = f.quotes;
  const items = Items.safeParse(q?.items);
  if (!q || !items.success || !f.guest_id || !f.properties) return skip("incomplete");
  if (q.status === "paid" || q.status === "expired") {
    await cancelFollowups(db, { quoteId: f.quote_id, reason: q.status === "paid" ? "paid" : "quote_expired" });
    return "cancelled";
  }
  const i = items.data;
  // Volvió y está pagando ahora: no se lo interrumpe, se mira de nuevo cuando venza la fecha guardada.
  const hold = forced ? null : await activeHold(db, f.quote_id, now);
  if (hold) {
    await set({ due_at: new Date(Date.parse(hold.expiresAt) + 60_000).toISOString() });
    return "rescheduled";
  }

  await track(db, {
    orgId: f.org_id,
    propertyId: f.property_id,
    guestId: f.guest_id,
    name: "booking_abandoned",
    dedupKey: `booking_abandoned:${f.quote_id}`,
    source: "web",
    channel: "web",
    occurredAt: now.toISOString(),
    valueCents: Number(q.total_cents),
    currency: q.currency === "USD" ? "USD" : "ARS",
    properties: { quote_id: f.quote_id },
  });

  const [later, reminded, consent, conv] = await Promise.all([
    db
      .from("reservations")
      .select("id")
      .eq("property_id", f.property_id)
      .eq("guest_id", f.guest_id)
      .in("status", ["tentative", "confirmed", "checked_in"])
      .gte("created_at", q.created_at)
      .limit(1),
    db
      .from("quote_followups")
      .select("id")
      .eq("property_id", f.property_id)
      .eq("guest_id", f.guest_id)
      .eq("step", "web_2h")
      .eq("status", "sent")
      .gte("sent_at", new Date(now.getTime() - 7 * 86_400_000).toISOString())
      .limit(1),
    db
      .from("consents")
      .select("granted")
      .eq("guest_id", f.guest_id)
      .eq("kind", "marketing_whatsapp")
      .order("at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("conversations")
      .select("id")
      .eq("property_id", f.property_id)
      .eq("guest_id", f.guest_id)
      .eq("channel", "whatsapp")
      .order("last_inbound_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (later.data?.length) {
    await cancelFollowups(db, { quoteId: f.quote_id, reason: "paid" });
    return "cancelled";
  }
  if (reminded.data?.length) return skip("already_reminded");
  const free = await previewQuote(db, {
    propertyId: f.property_id,
    unitTypeId: i.unit_type_id,
    ratePlanId: i.rate_plan_id,
    checkIn: i.check_in,
    checkOut: i.check_out,
    adults: i.adults,
    children: i.children,
    childrenAges: i.children_ages ?? [],
    channel: WEB_CHANNEL,
    today: toLocalDateString(now, f.properties.timezone),
    now,
    holdQuoteId: f.quote_id,
  });
  if (!free.ok || !free.verified) return skip("no_longer_available");

  const whatsapp = consent.data?.granted === true && conv.data;
  const channels: ContactChannel[] = whatsapp ? ["whatsapp_session", "email"] : ["email"];
  const due = new Date(f.due_at);
  const validUntil = q.valid_until ? new Date(q.valid_until) : new Date(due.getTime() + 36 * 3_600_000);
  const r = await requestContact(db, {
    orgId: f.org_id,
    propertyId: f.property_id,
    guestId: f.guest_id,
    conversationId: whatsapp ? whatsapp.id : null,
    // Es sobre algo que la persona dejó a medias y se le avisó en el formulario: no es una campaña.
    purpose: "relationship",
    source: "abandoned_booking",
    priority: 80,
    allowedChannels: channels,
    window: { notBefore: now, notAfter: new Date(validUntil.getTime() - 3_600_000) },
    dedupKey: `abandoned_booking:${f.quote_id}`,
    now,
  });
  if (r.decision === "rejected") return skip(r.reason, r.logId);
  if (new Date(r.sendAt).getTime() > now.getTime() + 60_000) {
    await set({ due_at: r.sendAt, channel: r.channel, contact_log_id: r.logId });
    return "rescheduled";
  }

  // Se marca antes de mandar: si dos procesos llegan juntos, uno solo sigue.
  const { data: claimed, error } = await db
    .from("quote_followups")
    .update({ status: "sent", channel: r.channel, contact_log_id: r.logId, sent_at: now.toISOString() })
    .eq("id", f.id)
    .eq("status", "scheduled")
    .select("id");
  if (error) throw new Error(`recordatorio ${f.id}: ${error.message}`);
  if (!claimed?.length) return "cancelled";

  let body: string;
  let problem: string | null = null;
  if (r.channel === "whatsapp_session" && whatsapp) {
    const t = TEXTS[langFrom(q.language)];
    body = `${t.mail.hi(i.contact?.first_name ?? "")} ${t.mail.reminder} ${i.unit_type ?? ""}. ${appUrl()}/r/${f.properties.slug}/reserva/${f.quote_id}`;
    const s = await sendToConversation(db, {
      orgId: f.org_id,
      conversationId: whatsapp.id,
      senderType: "system",
      content: { type: "text", body },
    });
    if (!s.ok) problem = s.reason;
  } else {
    const s = await sendBookingEmail(db, f.quote_id, "reminder");
    body = s.text;
    if (s.status === "failed") problem = s.error;
  }
  if (problem) {
    await set({ status: "failed", skip_reason: problem.slice(0, 300), sent_at: null });
    await markContact(db, r.logId, { decision: "cancelled", reason: problem.slice(0, 300) });
    return "failed";
  }
  await set({ body });
  await markContact(db, r.logId, { decision: "sent" });
  return "sent";
}

/** Un turno: todo lo vencido o, si viene `followupId`, ese recordatorio sin esperar las 2 horas. */
export async function runAbandonedBookings(
  db: Db,
  now = new Date(),
  opts: { propertyId?: string; followupId?: string } = {},
): Promise<Record<AbandonedOutcome, number>> {
  const out: Record<AbandonedOutcome, number> = { sent: 0, rescheduled: 0, skipped: 0, cancelled: 0, failed: 0 };
  for (const f of await load(db, now, opts)) {
    try {
      out[await remind(db, f, now, !!opts.followupId)]++;
    } catch (err) {
      out.failed++;
      console.error("Recordatorio de reserva web falló", f.id, err instanceof Error ? err.message : err);
    }
  }
  return out;
}
