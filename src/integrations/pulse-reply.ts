// Pulso contestado, por el conserje o por WhatsApp. Guarda la nota, y si es de 3 o menos avisa al
// encargado en el acto. Por WhatsApp además pregunta qué pasó, y lo que la persona cuente queda en la
// tarea para resolver; desde ahí contesta una persona, no el vendedor.
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInTimeZone } from "date-fns-tz";
import { savePulse } from "@/domain/concierge/pulse";
import type { StayRef } from "@/domain/concierge/tasks";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { parsePulse } from "@/domain/satisfaction/pulse-answer";
import type { Database, Json } from "@/lib/supabase/database.types";
import { sendToConversation } from "./channels";
import { notifyManager } from "./notify-manager";

type Db = SupabaseClient<Database>;
type Meta = Record<string, Json | undefined>;
const metaOf = (m: Json): Meta =>
  m && typeof m === "object" && !Array.isArray(m) ? m : {};

/** Cuánto tiempo un número suelto cuenta como respuesta al pulso. */
const ANSWER_HOURS = 36;

export async function recordPulse(
  db: Db,
  stay: StayRef,
  p: {
    score: number;
    comment: string;
    today: string;
    settings: unknown;
    unitName: string | null;
    conversationId?: string | null;
  },
) {
  const r = await savePulse(db, stay, p);
  if (r.low && !r.repeated)
    await notifyManager(db, {
      orgId: stay.orgId,
      propertyId: stay.propertyId,
      conversationId: p.conversationId ?? null,
      guestId: stay.guestId,
      kind: "task",
      managerPhone: botSettingsFrom(p.settings).manager_phone,
      text: `Un huésped alojado${p.unitName ? ` en ${p.unitName}` : ""} puso ${p.score} de 5 en "¿Cómo va todo?". Acercate a ver qué pasó.`,
    });
  return r;
}

/**
 * ¿Este mensaje contesta el pulso (o la pregunta de qué pasó)? Devuelve true si ya está atendido y
 * no hace falta que responda el vendedor.
 */
export async function answerPulseMessage(
  db: Db,
  m: {
    conversationId: string;
    messageId: string;
    text: string | null;
    replyId: string | null;
    now?: Date;
  },
): Promise<boolean> {
  const now = m.now ?? new Date();
  const { data: asked, error } = await db
    .from("messages")
    .select("id, meta, conversations(org_id, property_id)")
    .eq("conversation_id", m.conversationId)
    .eq("direction", "out")
    .not("meta->>survey", "is", null)
    .gte(
      "sent_at",
      new Date(now.getTime() - ANSWER_HOURS * 3_600_000).toISOString(),
    )
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`pulso: ${error.message}`);
  const meta = metaOf(asked?.meta ?? null);
  const reservationId = meta.reservation_id;
  if (!asked || meta.answered || typeof reservationId !== "string")
    return false;

  const answer = meta.survey === "pulse" ? parsePulse(m.text, m.replyId) : null;
  if (meta.survey === "pulse" && !answer) return false;
  if (meta.survey === "pulse_why" && !m.text?.trim()) return false;

  // La toma un solo mensaje: dos seguidos no la contestan dos veces.
  const { data: mine, error: claimError } = await db
    .from("messages")
    .update({ meta: { ...meta, answered: true } as NonNullable<Json> })
    .eq("id", asked.id)
    .is("meta->answered", null)
    .select("id");
  if (claimError) throw new Error(`pulso: ${claimError.message}`);
  if (!mine.length) return false;

  if (meta.survey === "pulse_why") {
    await addReason(db, reservationId, m.text!.trim());
    return true;
  }
  const { data: r, error: stayError } = await db
    .from("reservations")
    .select(
      "id, org_id, property_id, guest_id, status, reservation_units(unit_id, active, units(name)), properties(timezone, settings)",
    )
    .eq("id", reservationId)
    .single();
  if (stayError) throw new Error(`pulso: ${stayError.message}`);
  if (r.status !== "checked_in" && r.status !== "confirmed") return false;
  const unit = r.reservation_units.find((u) => u.active);
  const { data: raw } = await db
    .from("messages")
    .select("meta")
    .eq("id", m.messageId)
    .single();
  await db
    .from("messages")
    .update({
      meta: {
        ...metaOf(raw?.meta ?? null),
        survey_answer: true,
      } as NonNullable<Json>,
    })
    .eq("id", m.messageId);
  const { low } = await recordPulse(
    db,
    {
      orgId: r.org_id,
      propertyId: r.property_id,
      reservationId: r.id,
      guestId: r.guest_id,
      unitId: unit?.unit_id ?? null,
    },
    {
      ...answer!,
      today: formatInTimeZone(now, r.properties!.timezone, "yyyy-MM-dd"),
      settings: r.properties!.settings,
      unitName: unit?.units?.name ?? null,
      conversationId: m.conversationId,
    },
  );
  if (low)
    // Desde acá la atiende una persona.
    await db
      .from("conversations")
      .update({ bot_state: "handoff_requested" })
      .eq("id", m.conversationId);
  const ask = low && !answer!.comment;
  await sendToConversation(db, {
    orgId: r.org_id,
    conversationId: m.conversationId,
    senderType: "system",
    content: {
      type: "text",
      body: ask
        ? "Gracias por decírnoslo. ¿Qué pasó? Contanos por acá, que ya le avisamos al encargado para resolverlo hoy."
        : low
          ? "Gracias por contarnos. Ya le avisamos al encargado para resolverlo hoy."
          : "¡Qué bueno! Gracias por contarnos. Si necesitás algo, escribinos por acá.",
    },
    ...(ask ? { meta: { survey: "pulse_why", reservation_id: r.id } } : {}),
  });
  return true;
}

/** Suma lo que contó el huésped a la tarea de recuperación abierta. */
async function addReason(db: Db, reservationId: string, text: string) {
  const { data: t, error } = await db
    .from("tasks")
    .select("id, details")
    .eq("reservation_id", reservationId)
    .eq("type", "recovery")
    .like("source_ref", "pulse:%")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`pulso: ${error.message}`);
  if (!t) return;
  const { error: e } = await db
    .from("tasks")
    .update({ details: `El huésped contó: ${text}`.slice(0, 1000) })
    .eq("id", t.id);
  if (e) throw new Error(`pulso: ${e.message}`);
}
