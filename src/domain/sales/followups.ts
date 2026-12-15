// Seguimientos de cotizaciones sin seña: a las 24 h, 72 h y 7 días de enviada la cotización.
// Acá se programan, se cancelan y se arman los textos. El envío lo hace la tarea
// src/trigger/quote-followups.ts pasando por el motor de contacto.
// Se cancelan si el huésped contesta, paga, pide la baja, la oportunidad se pierde, una persona
// del equipo toma la conversación o la cotización vence.
// Textos: cortos, sin descuentos (el precio no se toca). Escasez solo si la disponibilidad
// verificada la confirma; reductor de riesgo solo si el hotel lo cargó en sus palancas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const FOLLOWUP_STEPS = ["24h", "72h", "7d"] as const;
export type FollowupStep = (typeof FOLLOWUP_STEPS)[number];

export const CANCEL_REASONS = [
  "guest_replied",
  "paid",
  "opted_out",
  "quote_expired",
  "lost",
  "human_took_over",
  "manual",
  "replaced",
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

const HOUR = 3_600_000;

/**
 * Cuándo vence cada paso. El de 24 h tiene que salir con la ventana de WhatsApp abierta (así no
 * hace falta plantilla): si la ventana cierra antes, sale media hora antes del cierre, pero nunca
 * antes de 2 h de enviada la cotización.
 */
export function followupDueTimes(
  sentAt: Date,
  serviceWindowExpiresAt: Date | null,
): Record<FollowupStep, Date> {
  const t = sentAt.getTime();
  let first = t + 24 * HOUR;
  if (serviceWindowExpiresAt) {
    const beforeClose = serviceWindowExpiresAt.getTime() - 30 * 60_000;
    first = Math.max(t + 2 * HOUR, Math.min(first, beforeClose));
  }
  return {
    "24h": new Date(first),
    "72h": new Date(t + 72 * HOUR),
    "7d": new Date(t + 7 * 24 * HOUR),
  };
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const OPT_OUT = [
  /\bno me (escriban|escribas|contacten|contactes|molesten|jodan)\b/,
  /\bno me (manden|mandes|escriban|escribas) (mas|nada)\b/,
  /\bdej(en|a|e) de (escribirme|mandarme|molestar|escribir|mandar mensajes)/,
  /\b(dar|darme|denme|deme|quiero la|pido la|solicito la) de baja\b/,
  /\bdarme de baja\b/,
  /\bno quiero (recibir (mas )?(mensajes|promociones|nada)|que me (escriban|manden|contacten))/,
  /^(stop|baja|unsubscribe)$/,
];

/** El huésped pide que no le escriban más. */
export function isOptOutText(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = normalize(text).replace(/[.!¡¿?]+$/g, "");
  return OPT_OUT.some((re) => re.test(t));
}

// ---------- Textos ----------

export type FollowupTextInput = {
  step: FollowupStep;
  firstName: string | null;
  propertyName: string;
  unitType: string | null;
  checkIn: string | null; // YYYY-MM-DD
  checkOut: string | null;
  link: string | null;
  /** Unidades libres de ese tipo para esas fechas, solo si la disponibilidad está verificada. */
  unitsFreeVerified: number | null;
  /** Reductor de riesgo cargado por el hotel (palanca risk_reducer), si hay. */
  riskReducer: string | null;
};

const ddmm = (d: string | null) =>
  d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : "";

/** Escasez real: solo con disponibilidad verificada y 2 o menos unidades libres. */
export function scarcityLine(unitsFreeVerified: number | null): string | null {
  if (unitsFreeVerified === null || unitsFreeVerified < 1) return null;
  if (unitsFreeVerified === 1)
    return "Para esas fechas me queda una sola de ese tipo.";
  if (unitsFreeVerified === 2)
    return "Para esas fechas me quedan dos de ese tipo.";
  return null;
}

/** Texto libre para mandar dentro de la conversación abierta (o por email). */
export function followupText(i: FollowupTextInput): string {
  const hola = i.firstName ? `Hola ${i.firstName}` : "Hola";
  const fechas =
    i.checkIn && i.checkOut
      ? ` del ${ddmm(i.checkIn)} al ${ddmm(i.checkOut)}`
      : "";
  const unidad = i.unitType ? ` de ${i.unitType}` : "";
  const escasez = scarcityLine(i.unitsFreeVerified);
  const parts: string[] = [];
  if (i.step === "24h") {
    parts.push(`${hola}, ¿pudiste ver la cotización${unidad}${fechas}?`);
    if (escasez) parts.push(escasez);
    if (i.link)
      parts.push(
        `Te dejo el link de la seña por si querés asegurarla: ${i.link}`,
      );
    parts.push("Cualquier duda, escribime y lo vemos.");
  } else if (i.step === "72h") {
    parts.push(
      `${hola}, te escribo por la estadía${fechas} en ${i.propertyName}.`,
    );
    if (i.riskReducer) parts.push(i.riskReducer);
    else if (escasez) parts.push(escasez);
    if (i.link) parts.push(`Si te sirve, la seña se paga acá: ${i.link}`);
    parts.push("Y si preferís otra fecha, decime y te busco la más cercana.");
  } else {
    parts.push(
      `${hola}, último mensaje sobre tu consulta${fechas} en ${i.propertyName}, así no te lleno el teléfono.`,
    );
    if (i.link) parts.push(`El link de la seña sigue acá: ${i.link}`);
    parts.push(
      "Si más adelante querés retomarlo, escribime y lo armamos de nuevo.",
    );
  }
  return parts.join(" ");
}

/** Plantillas para Meta (categoría marketing, a aprobar). Variables {{n}} en orden. */
export const FOLLOWUP_TEMPLATES: Record<
  FollowupStep,
  { name: string; body: string; variables: string[] }
> = {
  "24h": {
    name: "seguimiento_cotizacion_24h",
    body: "Hola {{1}}, ¿pudiste ver la cotización de {{2}} del {{3}} al {{4}}? Te dejo el link de la seña por si querés asegurarla: {{5}}. Cualquier duda, respondé este mensaje.",
    variables: ["nombre", "unidad", "llegada", "salida", "link_sena"],
  },
  "72h": {
    name: "seguimiento_cotizacion_72h",
    body: "Hola {{1}}, te escribo por la estadía del {{2}} al {{3}} en {{4}}. Si te sirve, la seña se paga acá: {{5}}. Y si preferís otra fecha, respondé y te busco la más cercana.",
    variables: ["nombre", "llegada", "salida", "alojamiento", "link_sena"],
  },
  "7d": {
    name: "seguimiento_cotizacion_7d",
    body: "Hola {{1}}, último mensaje sobre tu consulta del {{2}} al {{3}} en {{4}}. Si más adelante querés retomarlo, respondé este mensaje y lo armamos de nuevo.",
    variables: ["nombre", "llegada", "salida", "alojamiento"],
  },
};

export function templateParams(i: FollowupTextInput): string[] {
  const name = i.firstName ?? "";
  const ci = ddmm(i.checkIn);
  const co = ddmm(i.checkOut);
  if (i.step === "24h")
    return [name, i.unitType ?? "tu estadía", ci, co, i.link ?? ""];
  if (i.step === "72h") return [name, ci, co, i.propertyName, i.link ?? ""];
  return [name, ci, co, i.propertyName];
}

/** Deja las plantillas de seguimiento como borrador del hotel (idempotente). */
export async function ensureFollowupTemplates(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<Map<FollowupStep, { id: string; status: string }>> {
  await db.from("message_templates").upsert(
    FOLLOWUP_STEPS.map((step) => ({
      org_id: orgId,
      property_id: propertyId,
      name: FOLLOWUP_TEMPLATES[step].name,
      language: "es_AR",
      // Meta clasifica el seguimiento de una cotización como marketing: busca que compre.
      category: "marketing",
      body: FOLLOWUP_TEMPLATES[step].body,
      variables: FOLLOWUP_TEMPLATES[step].variables,
      status: "draft",
    })),
    { onConflict: "property_id,name,language", ignoreDuplicates: true },
  );
  const { data } = await db
    .from("message_templates")
    .select("id, name, status")
    .eq("property_id", propertyId)
    .eq("language", "es_AR")
    .in(
      "name",
      FOLLOWUP_STEPS.map((s) => FOLLOWUP_TEMPLATES[s].name),
    );
  const out = new Map<FollowupStep, { id: string; status: string }>();
  for (const step of FOLLOWUP_STEPS) {
    const t = (data ?? []).find(
      (r) => r.name === FOLLOWUP_TEMPLATES[step].name,
    );
    if (t) out.set(step, { id: t.id, status: t.status });
  }
  return out;
}

// ---------- Programar y cancelar ----------

export type ScheduleResult =
  | { scheduled: number; existing: number }
  | { scheduled: 0; skipped: "not_found" | "not_open" | "no_guest" };

/**
 * Programa los 3 pasos de una cotización enviada y sin pagar. Idempotente: si ya estaban, no
 * duplica (único por cotización y paso).
 */
export async function scheduleQuoteFollowups(
  db: Db,
  quoteId: string,
  now: Date = new Date(),
): Promise<ScheduleResult> {
  const { data: q } = await db
    .from("quotes")
    .select(
      "id, org_id, property_id, guest_id, opportunity_id, status, paid_at, created_at, opportunities(conversation_id, is_demo, conversations(last_inbound_at, channel)), properties(is_demo)",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) return { scheduled: 0, skipped: "not_found" };
  if (q.status !== "sent" || q.paid_at)
    return { scheduled: 0, skipped: "not_open" };
  if (!q.guest_id) return { scheduled: 0, skipped: "no_guest" };

  const conv = q.opportunities?.conversations ?? null;
  const windowExpires =
    conv?.channel === "whatsapp" && conv.last_inbound_at
      ? new Date(new Date(conv.last_inbound_at).getTime() + 24 * HOUR)
      : null;
  const sentAt = new Date(q.created_at);
  const due = followupDueTimes(sentAt, windowExpires);
  const isDemo = Boolean(q.properties?.is_demo || q.opportunities?.is_demo);
  const rows = FOLLOWUP_STEPS.map((step) => ({
    org_id: q.org_id,
    property_id: q.property_id,
    quote_id: q.id,
    opportunity_id: q.opportunity_id,
    conversation_id: q.opportunities?.conversation_id ?? null,
    guest_id: q.guest_id,
    step,
    // Un paso que ya quedó atrás (cotización vieja) sale en el próximo turno de la tarea.
    due_at: new Date(
      Math.max(due[step].getTime(), now.getTime()),
    ).toISOString(),
    status: "scheduled",
    is_demo: isDemo,
  }));
  const { data: inserted, error } = await db
    .from("quote_followups")
    .upsert(rows, { onConflict: "quote_id,step", ignoreDuplicates: true })
    .select("id");
  if (error) throw new Error(`quote_followups: ${error.message}`);
  const n = inserted?.length ?? 0;
  return { scheduled: n, existing: rows.length - n };
}

export type CancelTarget =
  | { quoteId: string; conversationId?: undefined }
  | { conversationId: string; quoteId?: undefined };

/** Cancela los pasos pendientes y anota el evento quote_followup_cancelled. Devuelve cuántos. */
export async function cancelFollowups(
  db: Db,
  target: CancelTarget & { reason: CancelReason },
): Promise<number> {
  let q = db
    .from("quote_followups")
    .update({ status: "cancelled", cancel_reason: target.reason })
    .eq("status", "scheduled");
  if (target.quoteId !== undefined) q = q.eq("quote_id", target.quoteId);
  else if (target.conversationId !== undefined)
    q = q.eq("conversation_id", target.conversationId);
  else return 0;
  const { data, error } = await q.select(
    "id, org_id, property_id, guest_id, quote_id, step",
  );
  if (error) throw new Error(`quote_followups: ${error.message}`);
  const rows = data ?? [];
  if (rows.length)
    await track(
      db,
      rows.map((r) => ({
        orgId: r.org_id,
        propertyId: r.property_id,
        guestId: r.guest_id,
        name: "quote_followup_cancelled" as const,
        dedupKey: `fu-cancel:${r.id}`,
        source: "system" as const,
        properties: {
          quote_id: r.quote_id,
          step: r.step,
          reason: target.reason,
        },
      })),
    );
  return rows.length;
}

/**
 * Llega un mensaje del huésped: se cancelan los seguimientos de esa conversación. Si el mensaje
 * pide que no le escriban más, además se registra la baja de WhatsApp y el evento opt_out.
 */
export async function cancelFollowupsForInbound(
  db: Db,
  jobs: readonly { conversationId: string; messageId: string }[],
): Promise<void> {
  const byConversation = new Map<string, string[]>();
  for (const j of jobs)
    byConversation.set(j.conversationId, [
      ...(byConversation.get(j.conversationId) ?? []),
      j.messageId,
    ]);
  for (const [conversationId, messageIds] of byConversation) {
    const { count } = await db
      .from("quote_followups")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conversationId)
      .eq("status", "scheduled");
    const { data: msgs } = await db
      .from("messages")
      .select("id, body, transcript")
      .in("id", messageIds);
    const optOut = (msgs ?? []).some(
      (m) => isOptOutText(m.body) || isOptOutText(m.transcript),
    );
    if (optOut)
      await registerOptOut(db, conversationId, messageIds[0] ?? conversationId);
    if (!count) continue;
    await cancelFollowups(db, {
      conversationId,
      reason: optOut ? "opted_out" : "guest_replied",
    });
  }
}

/** Baja de WhatsApp de marketing pedida en la conversación. Nunca más por ese canal. */
async function registerOptOut(
  db: Db,
  conversationId: string,
  ref: string,
): Promise<void> {
  const { data: c } = await db
    .from("conversations")
    .select("org_id, property_id, guest_id, channel")
    .eq("id", conversationId)
    .maybeSingle();
  if (!c?.guest_id) return;
  const channel = c.channel === "email" ? "email" : "whatsapp";
  const { data: already } = await db
    .from("suppressions")
    .select("id")
    .eq("guest_id", c.guest_id)
    .eq("channel", channel)
    .limit(1);
  if (!already?.length)
    await db.from("suppressions").insert({
      org_id: c.org_id,
      guest_id: c.guest_id,
      channel,
      reason: "unsubscribe",
    });
  await track(db, {
    orgId: c.org_id,
    propertyId: c.property_id,
    guestId: c.guest_id,
    name: "opt_out",
    dedupKey: `opt_out:${ref}`,
    source: "system",
    channel,
    properties: { conversation_id: conversationId, how: "message" },
  });
}
