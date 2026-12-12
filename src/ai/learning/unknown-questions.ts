// "Lo que el bot no supo": cada pregunta que el vendedor no pudo responder con sus datos queda
// anotada (agrupando las parecidas y contando cuántas veces se hizo). Cuando una persona carga
// la respuesta, se crea un dato en la base de conocimiento y desde ese momento el vendedor lo
// sabe (entra en DATOS DEL ALOJAMIENTO del próximo turno).
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import {
  findSimilarQuestion,
  normalizeQuestion,
} from "@/domain/sales/question-match";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export async function recordUnknownQuestion(
  db: Db,
  input: {
    orgId: string;
    propertyId: string;
    conversationId: string | null;
    messageId: string | null;
    guestId: string | null;
    channel: string | null;
    question: string;
    topic: string | null;
    now?: Date;
  },
): Promise<{ id: string; timesAsked: number; grouped: boolean }> {
  const at = (input.now ?? new Date()).toISOString();
  const { data: open } = await db
    .from("bot_unknown_questions")
    .select("id, question, times_asked")
    .eq("property_id", input.propertyId)
    .eq("status", "open")
    .order("last_asked_at", { ascending: false })
    .limit(300);
  const same = findSimilarQuestion(input.question, open ?? []);

  let row: { id: string; times_asked: number };
  if (same) {
    const { data, error } = await db
      .from("bot_unknown_questions")
      .update({
        times_asked: same.times_asked + 1,
        last_asked_at: at,
        conversation_id: input.conversationId,
        message_id: input.messageId,
      })
      .eq("id", same.id)
      .select("id, times_asked")
      .single();
    if (error) throw error;
    row = data;
  } else {
    const { data, error } = await db
      .from("bot_unknown_questions")
      .insert({
        org_id: input.orgId,
        property_id: input.propertyId,
        conversation_id: input.conversationId,
        message_id: input.messageId,
        question: input.question,
        topic: input.topic,
        last_asked_at: at,
      })
      .select("id, times_asked")
      .single();
    if (error) throw error;
    row = data;
  }

  await track(db, {
    orgId: input.orgId,
    propertyId: input.propertyId,
    guestId: input.guestId,
    name: "bot_unanswered",
    dedupKey: `unanswered:${input.conversationId ?? "sin"}:${normalizeQuestion(input.question).slice(0, 80)}`,
    source: "system",
    channel: input.channel,
    properties: {
      question_id: row.id,
      topic: input.topic ?? undefined,
      conversation_id: input.conversationId ?? undefined,
    },
  });
  return { id: row.id, timesAsked: row.times_asked, grouped: Boolean(same) };
}

export type AnswerInput = {
  orgId: string;
  propertyId: string;
  questionId: string;
  title: string;
  content: string;
  topic: string;
  userId: string | null;
};

/**
 * Carga la respuesta: crea el dato en knowledge_items y marca la pregunta como respondida.
 * Con el cliente del usuario, RLS decide si puede.
 */
export async function answerUnknownQuestion(
  db: Db,
  a: AnswerInput,
): Promise<
  | { ok: true; knowledgeItemId: string }
  | { ok: false; reason: "not_found" | "forbidden" }
> {
  const { data: q } = await db
    .from("bot_unknown_questions")
    .select("id, status")
    .eq("id", a.questionId)
    .eq("property_id", a.propertyId)
    .maybeSingle();
  if (!q || q.status !== "open") return { ok: false, reason: "not_found" };
  const { data: item, error } = await db
    .from("knowledge_items")
    .insert({
      org_id: a.orgId,
      property_id: a.propertyId,
      topic: a.topic,
      title: a.title,
      content: a.content,
    })
    .select("id")
    .single();
  if (error || !item) return { ok: false, reason: "forbidden" };
  const { data: updated } = await db
    .from("bot_unknown_questions")
    .update({
      status: "answered",
      knowledge_item_id: item.id,
      answered_by: a.userId,
      answered_at: new Date().toISOString(),
    })
    .eq("id", q.id)
    .select("id");
  if (!updated?.length) {
    await db.from("knowledge_items").delete().eq("id", item.id);
    return { ok: false, reason: "forbidden" };
  }
  return { ok: true, knowledgeItemId: item.id };
}

export async function dismissUnknownQuestion(
  db: Db,
  input: { propertyId: string; questionId: string; userId: string | null },
): Promise<boolean> {
  const { data } = await db
    .from("bot_unknown_questions")
    .update({
      status: "dismissed",
      answered_by: input.userId,
      answered_at: new Date().toISOString(),
    })
    .eq("id", input.questionId)
    .eq("property_id", input.propertyId)
    .eq("status", "open")
    .select("id");
  return Boolean(data?.length);
}
