// Cada 10 minutos: vence las cotizaciones cuya validez pasó (y cancela sus seguimientos) y
// despacha los seguimientos vencidos de cotizaciones sin seña. Cada paso pasa por el motor de
// contacto (source quote_followup): si lo frena, queda "skipped" con el motivo; si lo reprograma
// por horario, se corre el vencimiento; si lo aprueba, sale por el canal elegido.
import { logger, schedules } from "@trigger.dev/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { loadStayData } from "@/domain/booking/load";
import { evaluateStay } from "@/domain/booking/stay";
import {
  markContact,
  requestContact,
  type ContactChannel,
} from "@/domain/contact";
import { track } from "@/domain/events/track";
import {
  recordOutbound,
  loadConversationForSend,
} from "@/domain/messaging/outbound";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import {
  cancelFollowups,
  ensureFollowupTemplates,
  followupText,
  templateParams,
  type CancelReason,
  type FollowupStep,
  type FollowupTextInput,
} from "@/domain/sales/followups";
import { expireDueQuotes } from "@/domain/sales/quotes";
import { sendToConversation } from "@/integrations/channels";
import { createDepositLink } from "@/integrations/mercadopago/checkout";
import { costMicros } from "@/integrations/whatsapp/pricing";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { runAbandonedBookings } from "./abandoned-bookings";

type Db = SupabaseClient<Database>;

const FOLLOWUP_CHANNELS: ContactChannel[] = [
  "whatsapp_session",
  "email",
  "whatsapp_template_marketing",
];

const Items = z
  .object({
    unit_type_id: z.string().optional(),
    unit_type: z.string().optional(),
    check_in: z.string().optional(),
    check_out: z.string().optional(),
    adults: z.number().optional(),
    children: z.number().optional(),
  })
  .partial();

const SELECT =
  "id, org_id, property_id, quote_id, conversation_id, guest_id, step, due_at, contact_log_id, created_at, " +
  "quotes(status, paid_at, created_at, valid_until, payment_link, items, availability_verified), " +
  "opportunities(stage), " +
  "conversations(bot_state, last_inbound_at, channel), " +
  "guests(first_name, display_name), " +
  "properties(name, settings)";

type FollowupRow = {
  id: string;
  org_id: string;
  property_id: string;
  quote_id: string;
  conversation_id: string | null;
  guest_id: string | null;
  step: FollowupStep;
  due_at: string;
  contact_log_id: string | null;
  created_at: string;
  quotes: {
    status: string;
    paid_at: string | null;
    created_at: string;
    valid_until: string | null;
    payment_link: string | null;
    items: unknown;
    availability_verified: boolean;
  } | null;
  opportunities: { stage: string } | null;
  conversations: {
    bot_state: string;
    last_inbound_at: string | null;
    channel: string;
  } | null;
  guests: { first_name: string | null; display_name: string | null } | null;
  properties: { name: string; settings: unknown } | null;
};

export type FollowupOutcome =
  "sent" | "rescheduled" | "skipped" | "cancelled" | "failed";

/** Motivo para cancelar antes de mandar, si corresponde (red de seguridad además de los avisos). */
export function cancelReasonFor(f: FollowupRow): CancelReason | null {
  const q = f.quotes;
  if (!q) return "manual";
  if (q.status === "paid" || q.paid_at) return "paid";
  if (q.status === "expired") return "quote_expired";
  if (f.opportunities?.stage === "lost") return "lost";
  if (f.opportunities?.stage === "confirmed") return "paid";
  const c = f.conversations;
  if (
    c &&
    (c.bot_state === "paused_by_human" || c.bot_state === "handoff_requested")
  )
    return "human_took_over";
  if (
    c?.last_inbound_at &&
    Date.parse(c.last_inbound_at) > Date.parse(q.created_at)
  )
    return "guest_replied";
  return null;
}

async function setFollowup(
  db: Db,
  id: string,
  patch: Database["public"]["Tables"]["quote_followups"]["Update"],
): Promise<void> {
  await db.from("quote_followups").update(patch).eq("id", id);
}

/** La cotización llegó al huésped: hay un mensaje saliente enviado después de crearla. */
async function quoteDelivered(db: Db, f: FollowupRow): Promise<boolean> {
  if (!f.conversation_id || !f.quotes) return false;
  const since = new Date(
    new Date(f.quotes.created_at).getTime() - 60_000,
  ).toISOString();
  const { count } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("conversation_id", f.conversation_id)
    .eq("direction", "out")
    .in("status", ["sent", "delivered", "read"])
    .gte("sent_at", since);
  return (count ?? 0) > 0;
}

/** Unidades libres verificadas para la escasez real; null si no se puede confirmar. */
async function unitsFreeVerified(
  db: Db,
  propertyId: string,
  items: z.infer<typeof Items>,
): Promise<number | null> {
  if (!items.unit_type_id || !items.check_in || !items.check_out) return null;
  try {
    const data = await loadStayData(
      db,
      propertyId,
      items.check_in,
      items.check_out,
    );
    const option = evaluateStay(data, {
      checkIn: items.check_in,
      checkOut: items.check_out,
      adults: items.adults ?? 2,
      children: items.children ?? 0,
    }).find((o) => o.unitTypeId === items.unit_type_id);
    return option?.ok && option.verified ? option.unitsFree : null;
  } catch {
    return null;
  }
}

async function buildText(db: Db, f: FollowupRow): Promise<FollowupTextInput> {
  const parsed = Items.safeParse(f.quotes?.items);
  const items = parsed.success ? parsed.data : {};
  let link = f.quotes?.payment_link ?? null;
  if (!link && f.quotes?.status === "sent" && f.quotes.availability_verified) {
    link =
      (await createDepositLink(db, f.quote_id).catch(() => null))?.url ?? null;
  }
  const settings = botSettingsFrom(f.properties?.settings);
  return {
    step: f.step,
    firstName:
      f.guests?.first_name ?? f.guests?.display_name?.split(" ")[0] ?? null,
    propertyName: f.properties?.name ?? "el alojamiento",
    unitType: items.unit_type ?? null,
    checkIn: items.check_in ?? null,
    checkOut: items.check_out ?? null,
    link,
    unitsFreeVerified: await unitsFreeVerified(db, f.property_id, items),
    riskReducer:
      settings.sales_levers.find((l) => l.kind === "risk_reducer")?.text ??
      null,
  };
}

async function deliver(
  db: Db,
  f: FollowupRow,
  channel: ContactChannel,
  logId: string,
): Promise<FollowupOutcome> {
  const input = await buildText(db, f);
  const body = followupText(input);
  let messageId: string | null = null;

  if (channel === "whatsapp_session") {
    if (!f.conversation_id) return fail(db, f, logId, "no_conversation");
    const r = await sendToConversation(db, {
      orgId: f.org_id,
      conversationId: f.conversation_id,
      senderType: "ai",
      content: { type: "text", body },
    });
    if (!r.ok) return fail(db, f, logId, r.reason);
    messageId = r.messageId;
  } else if (channel === "email") {
    // El email sale por la bandeja de salida; el despachador de Resend llega el día 13.
    const { error } = await db.from("outbox").upsert(
      {
        org_id: f.org_id,
        kind: "email",
        dedup_key: `quote_followup:${f.id}`,
        payload: {
          guest_id: f.guest_id,
          property_id: f.property_id,
          subject: `Tu consulta en ${input.propertyName}`,
          text: body,
          quote_id: f.quote_id,
          purpose: "quote_followup",
          // Si cuando se despacha la cotización ya se pagó o venció, no se manda.
          drop_if_quote_closed: true,
        },
      },
      { onConflict: "dedup_key", ignoreDuplicates: true },
    );
    if (error) return fail(db, f, logId, "outbox_error");
  } else if (channel === "whatsapp_template_marketing") {
    if (!f.conversation_id) return fail(db, f, logId, "no_conversation");
    const templates = await ensureFollowupTemplates(
      db,
      f.org_id,
      f.property_id,
    );
    const t = templates.get(f.step);
    if (!t) return fail(db, f, logId, "template_missing");
    const params = templateParams(input);
    if (t.status === "approved") {
      const r = await sendToConversation(db, {
        orgId: f.org_id,
        conversationId: f.conversation_id,
        senderType: "ai",
        content: { type: "template", templateId: t.id, params },
      });
      if (!r.ok) return fail(db, f, logId, r.reason);
      messageId = r.messageId;
    } else if (process.env.WHATSAPP_MODE !== "live") {
      // WhatsApp simulado: la plantilla no está aprobada por Meta, se registra como envío de prueba.
      const conv = await loadConversationForSend(
        db,
        f.conversation_id,
        f.org_id,
      );
      if (!conv) return fail(db, f, logId, "no_conversation");
      messageId = await recordOutbound(db, {
        conversation: conv,
        senderType: "ai",
        body,
        externalId: null,
        status: "sent",
        category: "marketing",
        costMicros: costMicros("marketing"),
        meta: { template: t.id, simulated: true, template_status: t.status },
      });
    } else {
      return fail(db, f, logId, "template_not_approved", "skipped");
    }
  } else {
    return fail(db, f, logId, "channel_not_supported", "skipped");
  }

  const now = new Date().toISOString();
  await setFollowup(db, f.id, {
    status: "sent",
    channel,
    body,
    message_id: messageId,
    contact_log_id: logId,
    sent_at: now,
  });
  await markContact(db, logId, { decision: "sent" });
  await track(db, {
    orgId: f.org_id,
    propertyId: f.property_id,
    guestId: f.guest_id,
    name: "quote_followup_sent",
    dedupKey: `fu-sent:${f.id}`,
    source: "system",
    channel,
    properties: { quote_id: f.quote_id, step: f.step, followup_id: f.id },
  });
  return "sent";
}

async function fail(
  db: Db,
  f: FollowupRow,
  logId: string | null,
  reason: string,
  status: "failed" | "skipped" = "failed",
): Promise<FollowupOutcome> {
  await setFollowup(db, f.id, {
    status,
    skip_reason: reason,
    contact_log_id: logId,
  });
  if (logId) await markContact(db, logId, { decision: "cancelled", reason });
  return status;
}

async function skip(
  db: Db,
  f: FollowupRow,
  reason: string,
  logId: string | null = null,
) {
  await setFollowup(db, f.id, {
    status: "skipped",
    skip_reason: reason,
    contact_log_id: logId,
  });
  return "skipped" as const;
}

/** Procesa un seguimiento vencido. */
export async function processFollowup(
  db: Db,
  f: FollowupRow,
  now: Date,
): Promise<FollowupOutcome> {
  const cancel = cancelReasonFor(f);
  if (cancel) {
    await cancelFollowups(db, { quoteId: f.quote_id, reason: cancel });
    return "cancelled";
  }
  if (!f.guest_id) return skip(db, f, "no_guest");
  const mode = botSettingsFrom(f.properties?.settings).mode;
  if (mode === "off" || mode === "shadow")
    return skip(db, f, `bot_mode_${mode}`);

  // Ya aprobado antes y reprogramado por horario: se manda por el canal que eligió el motor.
  if (f.contact_log_id) {
    const { data: log } = await db
      .from("contact_log")
      .select("id, decision, channel")
      .eq("id", f.contact_log_id)
      .maybeSingle();
    if (log?.decision === "scheduled" && log.channel)
      return deliver(db, f, log.channel, log.id);
    // Ya había salido (se cortó antes de marcar el paso): no se manda dos veces.
    if (log?.decision === "sent") {
      await setFollowup(db, f.id, { status: "sent", channel: log.channel });
      return "sent";
    }
  }

  if (!(await quoteDelivered(db, f))) return skip(db, f, "quote_not_delivered");

  const result = await requestContact(db, {
    orgId: f.org_id,
    propertyId: f.property_id,
    guestId: f.guest_id,
    conversationId: f.conversation_id,
    purpose: "marketing",
    source: "quote_followup",
    priority: f.step === "24h" ? 70 : f.step === "72h" ? 50 : 30,
    allowedChannels: FOLLOWUP_CHANNELS,
    window: {
      notBefore: now,
      notAfter: new Date(new Date(f.due_at).getTime() + 36 * 3_600_000),
    },
    dedupKey: `quote_followup:${f.quote_id}:${f.step}`,
    now,
  });
  if (result.decision === "rejected")
    return skip(db, f, result.reason, result.logId);
  if (new Date(result.sendAt).getTime() > now.getTime() + 60_000) {
    await setFollowup(db, f.id, {
      due_at: result.sendAt,
      channel: result.channel,
      contact_log_id: result.logId,
    });
    return "rescheduled";
  }
  return deliver(db, f, result.channel, result.logId);
}

/** Un turno de la tarea: vencer cotizaciones y despachar lo vencido. */
export async function runQuoteFollowups(
  db: Db,
  now: Date = new Date(),
  opts: { propertyId?: string; limit?: number } = {},
): Promise<{ expired: number; processed: Record<FollowupOutcome, number> }> {
  const expired = await expireDueQuotes(db, now, {
    propertyId: opts.propertyId,
  });
  let q = db
    .from("quote_followups")
    .select(SELECT)
    .eq("status", "scheduled")
    // El de las reservas web tiene su propio camino: src/trigger/abandoned-bookings.ts.
    .neq("step", "web_2h")
    .lte("due_at", now.toISOString())
    .order("due_at")
    .limit(opts.limit ?? 50);
  if (opts.propertyId) q = q.eq("property_id", opts.propertyId);
  const { data, error } = await q.overrideTypes<
    FollowupRow[],
    { merge: false }
  >();
  if (error) throw new Error(`quote_followups: ${error.message}`);
  const processed: Record<FollowupOutcome, number> = {
    sent: 0,
    rescheduled: 0,
    skipped: 0,
    cancelled: 0,
    failed: 0,
  };
  for (const f of data ?? []) {
    try {
      processed[await processFollowup(db, f, now)]++;
    } catch (err) {
      processed.failed++;
      logger.error("Seguimiento falló", {
        id: f.id,
        err: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return { expired, processed };
}

export const quoteFollowupsTask = schedules.task({
  id: "quote-followups",
  cron: "*/10 * * * *",
  maxDuration: 300,
  run: async () => {
    const db = createServiceClient();
    const followups = await runQuoteFollowups(db);
    return { ...followups, web: await runAbandonedBookings(db) };
  },
});
