// Puerta única del marketing y la relación (docs/MOTOR-CONTACTO.md, "Interfaz"): junta los hechos
// del huésped (bajas, consentimientos, ventana de WhatsApp, topes), le pide la decisión a
// decide.ts y deja una fila en contact_log con su clave para no duplicar. Versión provisoria:
// el día 14 se reemplaza por el motor completo con la misma firma.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import {
  countRecent,
  decideContact,
  policyFrom,
  type ContactChannel,
  type ContactPurpose,
  type ContactSource,
  type Decision,
  type GuestFacts,
  type RejectReason,
} from "./decide";

type Db = SupabaseClient<Database>;

const HOUR = 3_600_000;

export type ContactRequest = {
  orgId: string;
  propertyId: string;
  guestId: string;
  /** Conversación de WhatsApp donde se podría responder (escalón 1). */
  conversationId?: string | null;
  purpose: ContactPurpose;
  source: ContactSource;
  topic?: string;
  priority: number;
  allowedChannels: ContactChannel[];
  window: { notBefore: Date; notAfter: Date };
  dedupKey: string;
  now?: Date;
};

export type ContactResult =
  | {
      decision: "scheduled";
      channel: ContactChannel;
      sendAt: string;
      /** Sin modelo todavía (día 14): null. */
      expectedValue: number | null;
      /** Costo estimado en micro dólares. */
      cost: number;
      logId: string;
    }
  | { decision: "rejected"; reason: RejectReason | string; logId: string };

type LogRow = {
  id: string;
  decision: string;
  channel: ContactChannel | null;
  send_at: string | null;
  reason: string | null;
  cost_micros: number | null;
};

function fromLog(row: LogRow): ContactResult {
  if ((row.decision === "scheduled" || row.decision === "sent") && row.channel)
    return {
      decision: "scheduled",
      channel: row.channel,
      sendAt: row.send_at ?? new Date().toISOString(),
      expectedValue: null,
      cost: row.cost_micros ?? 0,
      logId: row.id,
    };
  return {
    decision: "rejected",
    reason: row.reason ?? "no_channel",
    logId: row.id,
  };
}

/** Lee de la base todo lo que el motor necesita saber del huésped. */
export async function loadGuestFacts(
  db: Db,
  req: Pick<
    ContactRequest,
    "orgId" | "propertyId" | "guestId" | "conversationId"
  >,
  now: Date,
): Promise<{ facts: GuestFacts; policy: ReturnType<typeof policyFrom> }> {
  const since = new Date(now.getTime() - 31 * 24 * HOUR).toISOString();
  const [
    guest,
    property,
    policy,
    consents,
    suppressions,
    conv,
    waConv,
    staying,
    log,
    preferences,
  ] = await Promise.all([
    db
      .from("guests")
      .select("email, timezone")
      .eq("id", req.guestId)
      .maybeSingle(),
    db
      .from("properties")
      .select("timezone")
      .eq("id", req.propertyId)
      .maybeSingle(),
    db
      .from("contact_policies")
      .select(
        "weekly_cap, monthly_cap, whatsapp_marketing_monthly_cap, send_from, send_to",
      )
      .eq("property_id", req.propertyId)
      .maybeSingle(),
    db
      .from("consents")
      .select("kind, granted, at")
      .eq("guest_id", req.guestId)
      .order("at", { ascending: false }),
    db.from("suppressions").select("channel").eq("guest_id", req.guestId),
    req.conversationId
      ? db
          .from("conversations")
          .select("channel, last_inbound_at")
          .eq("id", req.conversationId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    db
      .from("conversations")
      .select("id")
      .eq("guest_id", req.guestId)
      .eq("channel", "whatsapp")
      .not("last_inbound_at", "is", null)
      .limit(1),
    db
      .from("reservations")
      .select("id")
      .eq("guest_id", req.guestId)
      .eq("status", "checked_in")
      .limit(1),
    db
      .from("contact_log")
      .select("channel, purpose, decision, send_at, created_at")
      .eq("guest_id", req.guestId)
      .gte("created_at", since),
    db
      .from("email_preferences")
      .select("monthly, muted_topics")
      .eq("guest_id", req.guestId)
      .maybeSingle(),
  ]);

  // El consentimiento vale por la última decisión del huésped para ese canal.
  const latest = new Map<string, boolean>();
  for (const c of consents.data ?? [])
    if (!latest.has(c.kind)) latest.set(c.kind, c.granted);

  const c = conv.data;
  const windowExpires =
    c && c.channel === "whatsapp" && c.last_inbound_at
      ? new Date(new Date(c.last_inbound_at).getTime() + 24 * HOUR)
      : null;

  return {
    policy: policyFrom(policy.data),
    facts: {
      timezone:
        guest.data?.timezone ??
        property.data?.timezone ??
        "America/Argentina/Buenos_Aires",
      hasEmail: Boolean(guest.data?.email),
      suppressed: new Set((suppressions.data ?? []).map((s) => s.channel)),
      consents: {
        marketingEmail: latest.get("marketing_email") === true,
        marketingWhatsapp: latest.get("marketing_whatsapp") === true,
      },
      whatsappReplied: (waConv.data ?? []).length > 0,
      serviceWindowExpiresAt: windowExpires,
      staying: (staying.data ?? []).length > 0,
      emailMonthly: preferences.data?.monthly ?? false,
      mutedTopics: new Set(preferences.data?.muted_topics ?? []),
      recent: countRecent(log.data ?? [], now),
    },
  };
}

/**
 * Pide permiso para contactar. Siempre deja fila en contact_log. Con la misma clave devuelve la
 * decisión ya tomada (un reintento no decide dos veces ni suma dos veces a los topes).
 */
export async function requestContact(
  db: Db,
  req: ContactRequest,
): Promise<ContactResult> {
  const cols = "id, decision, channel, send_at, reason, cost_micros";
  const { data: existing } = await db
    .from("contact_log")
    .select(cols)
    .eq("dedup_key", req.dedupKey)
    .maybeSingle();
  if (existing) return fromLog(existing);

  const now = req.now ?? new Date();
  const { facts, policy } = await loadGuestFacts(db, req, now);
  const decision: Decision = decideContact({
    purpose: req.purpose,
    topic: req.topic,
    allowedChannels: req.allowedChannels,
    window: req.window,
    now,
    policy,
    guest: facts,
  });

  const { data: row, error } = await db
    .from("contact_log")
    .upsert(
      {
        org_id: req.orgId,
        property_id: req.propertyId,
        guest_id: req.guestId,
        purpose: req.purpose,
        source: req.source,
        priority: Math.max(1, Math.min(100, Math.round(req.priority))),
        requested_channels: req.allowedChannels,
        decision: decision.decision,
        channel: decision.decision === "scheduled" ? decision.channel : null,
        reason: decision.decision === "rejected" ? decision.reason : null,
        send_at:
          decision.decision === "scheduled"
            ? decision.sendAt.toISOString()
            : null,
        cost_micros:
          decision.decision === "scheduled" ? decision.costMicros : null,
        expected_value_cents: null,
        dedup_key: req.dedupKey,
      },
      { onConflict: "dedup_key", ignoreDuplicates: true },
    )
    .select(cols)
    .maybeSingle();
  if (error) throw new Error(`contact_log: ${error.message}`);
  // Otro proceso la escribió en paralelo: vale la primera.
  const saved =
    row ??
    (
      await db
        .from("contact_log")
        .select(cols)
        .eq("dedup_key", req.dedupKey)
        .single()
    ).data;
  if (!saved) throw new Error("contact_log: no se pudo leer la decisión");

  await track(db, {
    orgId: req.orgId,
    propertyId: req.propertyId,
    guestId: req.guestId,
    name:
      saved.decision === "rejected" ? "contact_rejected" : "contact_scheduled",
    dedupKey: `contact:${req.dedupKey}`,
    source: "system",
    channel: saved.channel,
    properties: {
      source: req.source,
      purpose: req.purpose,
      reason: saved.reason ?? undefined,
      send_at: saved.send_at ?? undefined,
    },
  });
  return fromLog(saved);
}

/** Marca el resultado de un contacto programado (enviado o frenado al momento de mandar). */
export async function markContact(
  db: Db,
  logId: string,
  patch: { decision: "sent" | "cancelled"; reason?: string },
): Promise<void> {
  await db
    .from("contact_log")
    .update({
      decision: patch.decision,
      ...(patch.reason ? { reason: patch.reason } : {}),
    })
    .eq("id", logId);
}
