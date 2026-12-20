// Puerta única del marketing y la relación (docs/MOTOR-CONTACTO.md, "Interfaz"): junta los hechos
// del huésped (bajas, consentimientos, ventana de WhatsApp, topes, silencios, presión), calcula el
// valor esperado, le pide la decisión a decide.ts y deja una fila en contact_log con su clave para
// no duplicar. Si el nuevo pedido le gana el lugar a uno programado de menos valor, ese otro queda
// cancelado con motivo "replaced" (y su emisor lo ve al ir a mandarlo).
import type { SupabaseClient } from "@supabase/supabase-js";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import {
  countRecent,
  decideContact,
  marketingSlotsFrom,
  policyFrom,
  type ContactChannel,
  type ContactPolicy,
  type ContactPurpose,
  type ContactSource,
  type Decision,
  type GuestFacts,
  type RejectReason,
  type ValueInput,
} from "./decide";
import { contactPressure } from "./pressure";
import {
  centsPerUsd,
  DEFAULT_MARGIN_CENTS,
  probabilityFor,
  type Learning,
  type ProbabilityRules,
} from "./value";

type Db = SupabaseClient<Database>;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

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
  /** Modo acelerado de prueba: no espera el horario permitido. */
  ignoreHours?: boolean;
};

export type ContactResult =
  | {
      decision: "scheduled";
      channel: ContactChannel;
      sendAt: string;
      /** Valor esperado en centavos de la moneda del hotel. */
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
  expected_value_cents: number | null;
};

const LOG_COLS =
  "id, decision, channel, send_at, reason, cost_micros, expected_value_cents";

function fromLog(row: LogRow): ContactResult {
  if ((row.decision === "scheduled" || row.decision === "sent") && row.channel)
    return {
      decision: "scheduled",
      channel: row.channel,
      sendAt: row.send_at ?? new Date().toISOString(),
      expectedValue:
        row.expected_value_cents === null
          ? null
          : Number(row.expected_value_cents),
      cost: row.cost_micros ?? 0,
      logId: row.id,
    };
  return {
    decision: "rejected",
    reason: row.reason ?? "no_channel",
    logId: row.id,
  };
}

const Rules = (raw: unknown): ProbabilityRules =>
  raw && typeof raw === "object" ? (raw as ProbabilityRules) : {};

/** Lee de la base todo lo que el motor necesita saber del huésped. */
export async function loadGuestFacts(
  db: Db,
  req: Pick<
    ContactRequest,
    "orgId" | "propertyId" | "guestId" | "conversationId"
  >,
  now: Date,
): Promise<{
  facts: GuestFacts;
  policy: ContactPolicy;
  value: Omit<ValueInput, "probability"> & {
    rules: ProbabilityRules;
    learning: Map<string, Learning>;
    segment: string | null;
  };
}> {
  const since = new Date(now.getTime() - 31 * DAY).toISOString();
  const today = now.toISOString().slice(0, 10);
  const [
    guest,
    property,
    policy,
    consents,
    suppressions,
    conv,
    waConv,
    stays,
    log,
    preferences,
    complaints,
    pulses,
    emails,
    waSent,
  ] = await Promise.all([
    db
      .from("guests")
      .select("email, phone_e164, timezone, segment")
      .eq("id", req.guestId)
      .maybeSingle(),
    db
      .from("properties")
      .select("timezone, currency, settings")
      .eq("id", req.propertyId)
      .maybeSingle(),
    db
      .from("contact_policies")
      .select(
        "weekly_cap, monthly_cap, whatsapp_marketing_monthly_cap, send_from, send_to, ev_threshold_multiplier, pressure_threshold, channel_costs, probability_rules, expected_margin_cents",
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
      .select("id, last_inbound_at")
      .eq("guest_id", req.guestId)
      .eq("channel", "whatsapp")
      .not("last_inbound_at", "is", null)
      .order("last_inbound_at", { ascending: false })
      .limit(1),
    db
      .from("reservations")
      .select("id, status, check_in")
      .eq("guest_id", req.guestId)
      .in("status", ["confirmed", "checked_in"])
      .gte("check_out", today),
    db
      .from("contact_log")
      .select(
        "id, channel, purpose, decision, send_at, created_at, outcome, topic, expected_value_cents",
      )
      .eq("guest_id", req.guestId)
      .or(`created_at.gte.${since},send_at.gte.${since}`),
    db
      .from("email_preferences")
      .select("monthly, muted_topics")
      .eq("guest_id", req.guestId)
      .maybeSingle(),
    db
      .from("feedback_items")
      .select("id")
      .eq("guest_id", req.guestId)
      .lte("sentiment", -1)
      .gte("created_at", new Date(now.getTime() - 60 * DAY).toISOString())
      .limit(1),
    db
      .from("events")
      .select("properties")
      .eq("guest_id", req.guestId)
      .in("name", ["pulse_answered", "nps_answered"])
      .gte("occurred_at", new Date(now.getTime() - 60 * DAY).toISOString())
      .limit(20),
    db
      .from("email_sends")
      .select("opened_at, clicked_at")
      .eq("guest_id", req.guestId)
      .in("status", ["sent", "delivered"])
      .order("sent_at", { ascending: false })
      .limit(12),
    db
      .from("contact_log")
      .select("send_at")
      .eq("guest_id", req.guestId)
      .eq("channel", "whatsapp_template_marketing")
      .eq("decision", "sent")
      .gte("send_at", new Date(now.getTime() - 90 * DAY).toISOString())
      .order("send_at", { ascending: false })
      .limit(2),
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

  const logRows = log.data ?? [];
  const staying = (stays.data ?? []).some((r) => r.status === "checked_in");
  const upcoming = (stays.data ?? []).some(
    (r) => r.status === "confirmed" && r.check_in > today,
  );
  const preArrivalOffers = logRows.filter(
    (r) =>
      r.topic === "pre_arrival" &&
      (r.decision === "scheduled" || r.decision === "sent"),
  ).length;

  const lowPulse = (pulses.data ?? []).some((e) => {
    const p = e.properties as { score?: unknown } | null;
    const score = Number(p?.score);
    return Number.isFinite(score) && score <= 3;
  });

  let unopened = 0;
  for (const e of emails.data ?? []) {
    if (e.opened_at || e.clicked_at) break;
    unopened++;
  }

  // Dos WhatsApp de marketing seguidos sin respuesta: pausa de 90 días desde el último.
  const lastInbound = waConv.data?.[0]?.last_inbound_at
    ? new Date(waConv.data[0].last_inbound_at)
    : null;
  const sentWa = (waSent.data ?? []).map((r) => new Date(r.send_at ?? 0));
  const ignoredTwo =
    sentWa.length === 2 &&
    sentWa[0]!.getTime() < now.getTime() - 48 * HOUR &&
    (!lastInbound || lastInbound < sentWa[1]!);
  const pausedUntil = ignoredTwo
    ? new Date(sentWa[0]!.getTime() + 90 * DAY)
    : null;

  const currency = property.data?.currency ?? "ARS";
  const marginCents = await expectedMargin(
    db,
    req.propertyId,
    guest.data?.segment ?? null,
    policy.data?.expected_margin_cents ?? null,
    currency,
    now,
  );
  const learningRows = await db
    .from("contact_learning")
    .select("segment, channel, purpose, alpha, beta")
    .eq("property_id", req.propertyId);
  const learning = new Map<string, Learning>();
  for (const l of learningRows.data ?? [])
    learning.set(`${l.segment}|${l.channel}|${l.purpose}`, {
      alpha: Number(l.alpha),
      beta: Number(l.beta),
    });

  return {
    policy: policyFrom(policy.data),
    value: {
      marginCents,
      centsPerUsd: centsPerUsd(currency),
      rules: Rules(policy.data?.probability_rules),
      learning,
      segment: guest.data?.segment ?? null,
    },
    facts: {
      timezone:
        guest.data?.timezone ??
        property.data?.timezone ??
        "America/Argentina/Buenos_Aires",
      hasEmail: Boolean(guest.data?.email),
      hasPhone: Boolean(guest.data?.phone_e164),
      suppressed: new Set((suppressions.data ?? []).map((s) => s.channel)),
      consents: {
        marketingEmail: latest.get("marketing_email") === true,
        marketingWhatsapp: latest.get("marketing_whatsapp") === true,
        retargeting: latest.get("retargeting") === true,
      },
      whatsappReplied: (waConv.data ?? []).length > 0,
      serviceWindowExpiresAt: windowExpires,
      staying,
      upcomingStay: upcoming ? { preArrivalOffers } : null,
      recentComplaint: (complaints.data ?? []).length > 0 || lowPulse,
      whatsappPausedUntil: pausedUntil,
      unopenedEmailsInARow: unopened,
      pressure: contactPressure(logRows, now),
      hotelWhatsapp: Boolean(
        bookingEngineSettings(property.data?.settings).whatsapp,
      ),
      emailMonthly: preferences.data?.monthly ?? false,
      mutedTopics: new Set(preferences.data?.muted_topics ?? []),
      recent: countRecent(logRows, now),
      marketingSlots: marketingSlotsFrom(logRows, now),
    },
  };
}

/**
 * Margen esperado de una reserva directa: lo que cargó el hotel; si no, el promedio de sus
 * reservas del último año (del segmento si hay al menos 5); si no, un valor por defecto.
 */
async function expectedMargin(
  db: Db,
  propertyId: string,
  segment: string | null,
  configured: number | null,
  currency: string,
  now: Date,
): Promise<number> {
  if (configured !== null && configured > 0) return Number(configured);
  const { data } = await db
    .from("reservations")
    .select("total_cents, currency, guests(segment)")
    .eq("property_id", propertyId)
    .in("status", ["confirmed", "checked_in", "checked_out"])
    .gte(
      "check_in",
      new Date(now.getTime() - 365 * DAY).toISOString().slice(0, 10),
    )
    .limit(500);
  const rows = (data ?? []).filter(
    (r) => r.currency === currency && Number(r.total_cents) > 0,
  );
  const avg = (list: typeof rows) =>
    Math.round(
      list.reduce((s, r) => s + Number(r.total_cents), 0) / list.length,
    );
  const bySegment = segment
    ? rows.filter((r) => r.guests?.segment === segment)
    : [];
  if (bySegment.length >= 5) return avg(bySegment);
  if (rows.length > 0) return avg(rows);
  return DEFAULT_MARGIN_CENTS[currency] ?? DEFAULT_MARGIN_CENTS.ARS!;
}

/**
 * Pide permiso para contactar. Siempre deja fila en contact_log. Con la misma clave devuelve la
 * decisión ya tomada (un reintento no decide dos veces ni suma dos veces a los topes).
 */
export async function requestContact(
  db: Db,
  req: ContactRequest,
): Promise<ContactResult> {
  const { data: existing } = await db
    .from("contact_log")
    .select(LOG_COLS)
    .eq("dedup_key", req.dedupKey)
    .maybeSingle();
  if (existing) return fromLog(existing);

  const now = req.now ?? new Date();
  const { facts, policy, value } = await loadGuestFacts(db, req, now);
  const segment = value.segment ?? "all";
  let decision: Decision = decideContact({
    purpose: req.purpose,
    topic: req.topic,
    source: req.source,
    allowedChannels: req.allowedChannels,
    window: req.window,
    now,
    policy,
    guest: facts,
    ignoreHours: req.ignoreHours,
    value: {
      marginCents: value.marginCents,
      centsPerUsd: value.centsPerUsd,
      probability: (channel) =>
        probabilityFor(
          req.source,
          channel,
          value.rules,
          value.learning.get(`${segment}|${channel}|${req.purpose}`) ??
            value.learning.get(`all|${channel}|${req.purpose}`),
        ),
    },
  });

  // Le gana el lugar a uno programado de menos valor: se cancela solo si sigue sin salir.
  if (decision.decision === "scheduled" && decision.replaces) {
    const { data: bumped } = await db
      .from("contact_log")
      .update({ decision: "cancelled", reason: "replaced" })
      .eq("id", decision.replaces)
      .eq("decision", "scheduled")
      .select("id");
    if (!bumped?.length)
      decision = { decision: "rejected", reason: "weekly_cap" };
  }

  const { data: row, error } = await db
    .from("contact_log")
    .upsert(
      {
        org_id: req.orgId,
        property_id: req.propertyId,
        guest_id: req.guestId,
        purpose: req.purpose,
        source: req.source,
        topic: req.topic ?? null,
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
        expected_value_cents:
          decision.decision === "scheduled"
            ? decision.expectedValueCents
            : null,
        dedup_key: req.dedupKey,
      },
      { onConflict: "dedup_key", ignoreDuplicates: true },
    )
    .select(LOG_COLS)
    .maybeSingle();
  if (error) throw new Error(`contact_log: ${error.message}`);
  // Otro proceso la escribió en paralelo: vale la primera.
  const saved =
    row ??
    (
      await db
        .from("contact_log")
        .select(LOG_COLS)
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

/** Lo que ya decidió el motor para un contacto (para que el emisor no mande uno cancelado). */
export async function contactStatus(
  db: Db,
  logId: string,
): Promise<ContactResult | null> {
  const { data } = await db
    .from("contact_log")
    .select(LOG_COLS)
    .eq("id", logId)
    .maybeSingle();
  return data ? fromLog(data) : null;
}
