// "¿Cómo va todo?" del conserje: una respuesta por día y por estadía, del 1 al 5. Si es de 3 o
// menos se crea una tarea urgente para resolverlo mientras la persona sigue alojada, y el motor de
// contacto deja de mandarle ventas. La encuesta de salida está en satisfaction/survey.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createGuestTask, type StayRef } from "./tasks";

type Db = SupabaseClient<Database>;

export const LOW_PULSE = 3;

async function pulseSurvey(db: Db, stay: StayRef): Promise<string> {
  const find = () =>
    db
      .from("surveys")
      .select("id")
      .eq("property_id", stay.propertyId)
      .eq("kind", "pulse")
      .order("created_at")
      .limit(1)
      .maybeSingle();
  const { data, error } = await find();
  if (error) throw new Error(`pulso: ${error.message}`);
  if (data) return data.id;
  const { data: created, error: e } = await db
    .from("surveys")
    .insert({
      org_id: stay.orgId,
      property_id: stay.propertyId,
      kind: "pulse",
      questions: [
        { id: "pulso", tipo: "escala", texto: "¿Cómo va todo hasta ahora?" },
      ] as NonNullable<Json>,
    })
    .select("id")
    .single();
  if (e) throw new Error(`pulso: ${e.message}`);
  return created.id;
}

/** ¿Ya contestó hoy? */
export async function pulseToday(
  db: Db,
  stay: StayRef,
  today: string,
): Promise<boolean> {
  const { count, error } = await db
    .from("events")
    .select("id", { count: "exact", head: true })
    .eq("org_id", stay.orgId)
    .eq("dedup_key", pulseKey(stay, today));
  if (error) throw new Error(`pulso: ${error.message}`);
  return (count ?? 0) > 0;
}

const pulseKey = (stay: StayRef, today: string) =>
  `pulse:${stay.reservationId}:${today}`;

export async function savePulse(
  db: Db,
  stay: StayRef,
  p: { score: number; comment: string; today: string },
): Promise<{ low: boolean; repeated: boolean }> {
  const low = p.score <= LOW_PULSE;
  if (await pulseToday(db, stay, p.today)) return { low, repeated: true };
  const comment = p.comment.trim().slice(0, 600);
  const surveyId = await pulseSurvey(db, stay);
  const { error } = await db.from("survey_responses").insert({
    org_id: stay.orgId,
    property_id: stay.propertyId,
    survey_id: surveyId,
    guest_id: stay.guestId,
    reservation_id: stay.reservationId,
    score: p.score,
    answers: {
      pulso: p.score,
      ...(comment ? { comentario: comment } : {}),
    } as NonNullable<Json>,
  });
  if (error) throw new Error(`pulso: ${error.message}`);
  if (low)
    await createGuestTask(db, {
      stay,
      type: "recovery",
      title: `Huésped disconforme: puso ${p.score} de 5`,
      details:
        comment || "No dejó comentario. Acercate a preguntarle qué pasó.",
      priority: "urgent",
      minutes: 30,
      origin: "survey",
      ref: pulseKey(stay, p.today),
    });
  await track(db, {
    orgId: stay.orgId,
    propertyId: stay.propertyId,
    guestId: stay.guestId,
    name: "pulse_answered",
    dedupKey: pulseKey(stay, p.today),
    source: "web",
    confidence: "verified",
    properties: {
      score: p.score,
      comment: comment || undefined,
      reservation_id: stay.reservationId,
    },
  });
  return { low, repeated: false };
}
