// Cada 10 minutos: vence las cotizaciones cuya validez pasó, despacha los seguimientos vencidos de
// las conversaciones que quedaron sin respuesta y, a la mañana, le pasa al encargado los avisos de
// la noche. Antes de cada seguimiento se vuelve a mirar disponibilidad y precio, y cada envío pasa
// por el motor de contacto (source quote_followup): si lo frena, queda "skipped" con el motivo.
import { logger, schedules } from "@trigger.dev/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  composeFollowup,
  freshOffer,
  type FollowupContext,
} from "@/ai/seller/followup";
import { localDate } from "@/ai/seller/compose";
import {
  buildHistory,
  guestLine,
  knownQuotes,
  loadFacts,
} from "@/ai/seller/reply";
import { usableFirstName } from "@/ai/seller/names";
import { withinAiBudget, type Transport } from "@/ai/client";
import {
  markContact,
  requestContact,
  type ContactChannel,
} from "@/domain/contact";
import { track } from "@/domain/events/track";
import {
  recordOutbound,
  loadConversationForSend,
  renderTemplate,
} from "@/domain/messaging/outbound";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import {
  cancelFollowups,
  ensureFollowupTemplates,
  FOLLOWUP_TEMPLATES,
  templateParams,
  intoHours,
  type CancelReason,
  type FollowupStep,
} from "@/domain/sales/followups";
import { expireDueQuotes } from "@/domain/sales/quotes";
import { sendToConversation } from "@/integrations/channels";
import { runMorningNotices } from "@/integrations/morning-notices";
import { costMicros } from "@/integrations/whatsapp/pricing";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { runAbandonedBookings } from "./abandoned-bookings";

type Db = SupabaseClient<Database>;

const SELECT =
  "id, org_id, property_id, quote_id, opportunity_id, conversation_id, guest_id, step, due_at, contact_log_id, created_at, " +
  "quotes(status, paid_at), " +
  "opportunities(stage), " +
  "conversations(bot_state, status, last_inbound_at, channel), " +
  "guests(first_name, display_name, city, children_ages, has_pets, stays_count), " +
  "properties(id, name, city, timezone, currency, settings)";

type FollowupRow = {
  id: string;
  org_id: string;
  property_id: string;
  quote_id: string | null;
  opportunity_id: string | null;
  conversation_id: string | null;
  guest_id: string | null;
  step: FollowupStep;
  due_at: string;
  contact_log_id: string | null;
  created_at: string;
  quotes: { status: string; paid_at: string | null } | null;
  opportunities: { stage: string } | null;
  conversations: {
    bot_state: string;
    status: string;
    last_inbound_at: string | null;
    channel: string;
  } | null;
  guests: Parameters<typeof guestLine>[0];
  properties: {
    id: string;
    name: string;
    city: string | null;
    timezone: string;
    currency: string;
    settings: unknown;
  } | null;
};

export type FollowupOutcome =
  "sent" | "rescheduled" | "skipped" | "cancelled" | "failed";

/** Motivo para cancelar antes de mandar, si corresponde (red de seguridad además de los avisos). */
export function cancelReasonFor(
  f: Pick<
    FollowupRow,
    "created_at" | "quotes" | "opportunities" | "conversations"
  >,
): CancelReason | null {
  if (f.quotes?.status === "paid" || f.quotes?.paid_at) return "paid";
  const stage = f.opportunities?.stage;
  if (stage === "lost") return "lost";
  if (stage === "confirmed") return "paid";
  const c = f.conversations;
  if (!c) return "manual";
  if (c.bot_state !== "active") return "human_took_over";
  if (c.status === "closed") return "manual";
  if (
    c.last_inbound_at &&
    Date.parse(c.last_inbound_at) > Date.parse(f.created_at)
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

/** WhatsApp deja mandar texto libre hasta 24 h después del último mensaje del huésped. */
function windowOpen(f: FollowupRow, now: Date): boolean {
  const last = f.conversations?.last_inbound_at;
  return Boolean(last && now.getTime() - Date.parse(last) < 24 * 3_600_000);
}

/** Texto escrito por la IA con el precio de este momento, o el motivo por el que no sale. */
async function writeBody(
  db: Db,
  f: FollowupRow,
  now: Date,
  transport?: Transport,
): Promise<{ body: string } | { skip: string }> {
  const p = f.properties!;
  const settings = botSettingsFrom(p.settings);
  if (!(await withinAiBudget(db, f.org_id, f.property_id)))
    return { skip: "ai_budget" };
  const { data: rows, error } = await db
    .from("messages")
    .select(
      "id, direction, sender_type, body, media_type, media_path, transcript, draft_status, sent_at, meta",
    )
    .eq("conversation_id", f.conversation_id!)
    .order("sent_at", { ascending: false })
    .limit(40);
  if (error) throw new Error(`mensajes: ${error.message}`);
  const history = [...rows].reverse();
  const messages = await buildHistory(db, history);
  if (!messages.length) return { skip: "no_history" };
  const ctx: FollowupContext = {
    db,
    orgId: f.org_id,
    propertyId: f.property_id,
    conversationId: f.conversation_id,
    guestId: f.guest_id,
    opportunityId: f.opportunity_id,
    currency: p.currency === "USD" ? "USD" : "ARS",
    timezone: p.timezone,
    settings,
    now,
  };
  const known = await knownQuotes(db, f.guest_id, f.property_id, history, now);
  const offer = await freshOffer(ctx, known[0] ?? null);
  if (!offer) return { skip: "date_passed" };
  const facts = await loadFacts(
    db,
    p,
    f.conversations!.channel,
    settings,
    localDate(now, p.timezone),
  );
  const last = f.conversations!.last_inbound_at;
  const body = await composeFollowup(ctx, {
    step: f.step,
    facts,
    messages,
    guest: guestLine(f.guests),
    offer,
    hoursSinceGuest: last ? (now.getTime() - Date.parse(last)) / 3_600_000 : 99,
    transport,
  });
  return body ? { body } : { skip: "text_not_ok" };
}

async function deliver(
  db: Db,
  f: FollowupRow,
  channel: ContactChannel,
  logId: string,
  now: Date,
  transport?: Transport,
): Promise<FollowupOutcome> {
  if (!f.conversation_id || !f.properties)
    return fail(db, f, logId, "no_conversation");
  const propertyName = f.properties.name;
  let body: string;
  let messageId: string | null = null;

  if (channel === "whatsapp_session" || channel === "email") {
    const text = await writeBody(db, f, now, transport);
    if ("skip" in text) return fail(db, f, logId, text.skip, "skipped");
    body = text.body;
  } else {
    body = renderTemplate(
      FOLLOWUP_TEMPLATES[f.step].body,
      templateParams(
        usableFirstName(f.guests?.first_name) ??
          usableFirstName(f.guests?.display_name),
        propertyName,
      ),
    );
  }

  if (channel === "whatsapp_session") {
    // Mientras se escribía pudo contestar el huésped o tomarla una persona.
    const { data: fresh } = await db
      .from("conversations")
      .select("bot_state, status, last_inbound_at, channel")
      .eq("id", f.conversation_id)
      .single();
    const late = cancelReasonFor({ ...f, conversations: fresh });
    if (late) {
      await cancelFollowups(db, {
        conversationId: f.conversation_id,
        reason: late,
      });
      await markContact(db, logId, { decision: "cancelled", reason: late });
      return "cancelled";
    }
    const r = await sendToConversation(db, {
      orgId: f.org_id,
      conversationId: f.conversation_id,
      senderType: "ai",
      content: { type: "text", body },
    });
    if (!r.ok) return fail(db, f, logId, r.reason);
    messageId = r.messageId;
  } else if (channel === "email") {
    const { error } = await db.from("outbox").upsert(
      {
        org_id: f.org_id,
        kind: "email",
        dedup_key: `quote_followup:${f.id}`,
        payload: {
          guest_id: f.guest_id,
          property_id: f.property_id,
          subject: `Tu consulta en ${propertyName}`,
          text: body,
          quote_id: f.quote_id,
          purpose: "quote_followup",
        },
      },
      { onConflict: "dedup_key", ignoreDuplicates: true },
    );
    if (error) return fail(db, f, logId, "outbox_error");
  } else if (channel === "whatsapp_template_marketing") {
    const templates = await ensureFollowupTemplates(
      db,
      f.org_id,
      f.property_id,
    );
    const t = templates.get(f.step);
    if (!t) return fail(db, f, logId, "template_missing");
    if (t.status === "approved") {
      const r = await sendToConversation(db, {
        orgId: f.org_id,
        conversationId: f.conversation_id,
        senderType: "ai",
        content: {
          type: "template",
          templateId: t.id,
          params: templateParams(
            usableFirstName(f.guests?.first_name) ??
              usableFirstName(f.guests?.display_name),
            propertyName,
          ),
        },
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

  const sentAt = now.toISOString();
  await setFollowup(db, f.id, {
    status: "sent",
    channel,
    body,
    message_id: messageId,
    contact_log_id: logId,
    sent_at: sentAt,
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
  transport?: Transport,
): Promise<FollowupOutcome> {
  if (!f.conversation_id) return skip(db, f, "no_conversation");
  const cancel = cancelReasonFor(f);
  if (cancel) {
    await cancelFollowups(db, {
      conversationId: f.conversation_id,
      reason: cancel,
    });
    return "cancelled";
  }
  if (!f.guest_id) return skip(db, f, "no_guest");
  const settings = botSettingsFrom(f.properties?.settings);
  if (settings.mode === "off" || settings.mode === "shadow")
    return skip(db, f, `bot_mode_${settings.mode}`);

  // Ya aprobado antes y reprogramado por horario: se manda por el canal que eligió el motor.
  if (f.contact_log_id) {
    const { data: log } = await db
      .from("contact_log")
      .select("id, decision, channel")
      .eq("id", f.contact_log_id)
      .maybeSingle();
    if (log?.decision === "scheduled" && log.channel)
      return deliver(db, f, log.channel, log.id, now, transport);
    // Ya había salido (se cortó antes de marcar el paso): no se manda dos veces.
    if (log?.decision === "sent") {
      await setFollowup(db, f.id, { status: "sent", channel: log.channel });
      return "sent";
    }
  }

  // Con la charla abierta vale el horario de seguimientos del hotel (9 a 21). Con la ventana
  // cerrada decide el motor de contacto, con su propio horario.
  const open = windowOpen(f, now);
  const tz = f.properties!.timezone;
  if (open) {
    const at = intoHours(now, settings.followups, tz, 5);
    if (at > now) {
      await setFollowup(db, f.id, { due_at: at.toISOString() });
      return "rescheduled";
    }
  }
  const result = await requestContact(db, {
    orgId: f.org_id,
    propertyId: f.property_id,
    guestId: f.guest_id,
    conversationId: f.conversation_id,
    purpose: "marketing",
    source: "quote_followup",
    priority: f.step === "first" ? 70 : 50,
    allowedChannels: open
      ? ["whatsapp_session"]
      : ["email", "whatsapp_template_marketing"],
    window: {
      notBefore: now,
      notAfter: new Date(now.getTime() + 36 * 3_600_000),
    },
    dedupKey: `quote_followup:${f.id}`,
    now,
    ignoreHours: open,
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
  return deliver(db, f, result.channel, result.logId, now, transport);
}

/** Un turno de la tarea: vencer cotizaciones y despachar lo vencido. */
export async function runQuoteFollowups(
  db: Db,
  now: Date = new Date(),
  opts: { propertyId?: string; limit?: number; transport?: Transport } = {},
): Promise<{ expired: number; processed: Record<FollowupOutcome, number> }> {
  const expired = await expireDueQuotes(db, now, {
    propertyId: opts.propertyId,
  });
  let q = db
    .from("quote_followups")
    .select(SELECT)
    .eq("status", "scheduled")
    // El de las reservas web tiene su propio camino: src/trigger/abandoned-bookings.ts.
    .in("step", ["first", "second"])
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
      processed[await processFollowup(db, f, now, opts.transport)]++;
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
    const web = await runAbandonedBookings(db);
    return { ...followups, web, morning: await runMorningNotices(db) };
  },
});
