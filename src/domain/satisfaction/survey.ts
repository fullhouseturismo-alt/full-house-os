// Encuesta de salida: recomendación del 0 al 10, lo mejor y lo que mejoraría. Una por estadía. Quien
// pone 6 o menos genera una tarea para llamarlo; el pedido de reseña lo decide settings.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createGuestTask, type StayRef } from "@/domain/concierge/tasks";
import { track } from "@/domain/events/track";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const DETRACTOR = 6;

export const npsGroup = (n: number) =>
  n >= 9 ? "promotor" : n <= DETRACTOR ? "detractor" : "neutro";

/** ¿Ya se puede contestar? Desde el día de salida, o apenas hizo el check-out. */
export function surveyOpen(
  r: { status: string; check_out: string },
  today: string,
): boolean {
  return (
    r.status === "checked_out" ||
    (r.status === "checked_in" && r.check_out <= today)
  );
}

export async function surveyAnswer(
  db: Db,
  reservationId: string,
): Promise<{ id: string; nps: number } | null> {
  const { data, error } = await db
    .from("survey_responses")
    .select("id, nps")
    .eq("reservation_id", reservationId)
    .not("nps", "is", null)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`encuesta: ${error.message}`);
  return data ? { id: data.id, nps: data.nps! } : null;
}

async function exitSurvey(db: Db, stay: StayRef): Promise<string> {
  const { data, error } = await db
    .from("surveys")
    .select("id")
    .eq("property_id", stay.propertyId)
    .eq("kind", "post_stay")
    .order("created_at")
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`encuesta: ${error.message}`);
  if (data) return data.id;
  const { data: created, error: e } = await db
    .from("surveys")
    .insert({
      org_id: stay.orgId,
      property_id: stay.propertyId,
      kind: "post_stay",
      questions: [
        {
          id: "nps",
          tipo: "nps",
          texto: "Del 0 al 10, ¿cuánto nos recomendarías a un amigo?",
        },
        { id: "mejor", tipo: "texto", texto: "¿Qué fue lo mejor?" },
        { id: "mejorar", tipo: "texto", texto: "¿Qué mejorarías?" },
      ] as NonNullable<Json>,
    })
    .select("id")
    .single();
  if (e) throw new Error(`encuesta: ${e.message}`);
  return created.id;
}

export async function saveSurvey(
  db: Db,
  stay: StayRef,
  p: { nps: number; best: string; improve: string; now?: Date },
): Promise<{ detractor: boolean; repeated: boolean }> {
  const detractor = p.nps <= DETRACTOR;
  const best = p.best.trim().slice(0, 1000);
  const improve = p.improve.trim().slice(0, 1000);
  const { error } = await db
    .from("survey_responses")
    .insert({
      org_id: stay.orgId,
      property_id: stay.propertyId,
      survey_id: await exitSurvey(db, stay),
      guest_id: stay.guestId,
      reservation_id: stay.reservationId,
      nps: p.nps,
      answers: {
        nps: p.nps,
        ...(best ? { mejor: best } : {}),
        ...(improve ? { mejorar: improve } : {}),
      } as NonNullable<Json>,
    });
  // Doble toque: ya había contestado.
  if (error?.code === "23505") return { detractor, repeated: true };
  if (error) throw new Error(`encuesta: ${error.message}`);
  if (detractor)
    await createGuestTask(db, {
      stay,
      type: "recovery",
      title: `Se fue disconforme: puso ${p.nps} de 10`,
      details:
        improve || best || "No dejó comentario. Llamalo para saber qué pasó.",
      priority: "high",
      minutes: 24 * 60,
      origin: "survey",
      ref: `nps:${stay.reservationId}`,
      now: p.now,
    });
  await track(db, {
    orgId: stay.orgId,
    propertyId: stay.propertyId,
    guestId: stay.guestId,
    name: "nps_answered",
    dedupKey: `nps:${stay.reservationId}`,
    source: "web",
    confidence: "verified",
    properties: {
      nps: p.nps,
      group: npsGroup(p.nps),
      reservation_id: stay.reservationId,
    },
  });
  return { detractor, repeated: false };
}

/** Deja anotado que se le pidió la reseña (una vez por estadía y por canal). */
export async function trackReviewRequest(
  db: Db,
  stay: StayRef,
  channel: "guest_app" | "whatsapp" | "email",
): Promise<void> {
  await track(db, {
    orgId: stay.orgId,
    propertyId: stay.propertyId,
    guestId: stay.guestId,
    name: "review_requested",
    dedupKey: `review:${stay.reservationId}:${channel}`,
    source: "system",
    confidence: "verified",
    properties: { reservation_id: stay.reservationId, via: channel },
  });
}
