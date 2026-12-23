// Mensajes de Instagram que llegan por webhook: se identifica el alojamiento por la cuenta
// (external_ids.ig_account_id) y entran a la misma bandeja por el camino único del dominio.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { ingestMessage } from "@/domain/messaging/inbound";
import { parseInstagramWebhook } from "./client";

type Db = SupabaseClient<Database>;

export async function processInstagramPayload(db: Db, body: unknown) {
  let messages = 0;
  const toReply: { conversationId: string; messageId: string }[] = [];
  for (const m of parseInstagramWebhook(body)) {
    const { data, error } = await db
      .from("integrations")
      .select("org_id, property_id, properties(id, is_demo)")
      .eq("provider", "instagram")
      .eq("external_ids->>ig_account_id", m.accountId)
      .limit(1);
    if (error) throw new Error(`cuenta de Instagram: ${error.message}`);
    const i = data[0];
    if (!i?.properties) continue;
    const r = await ingestMessage(db, {
      orgId: i.org_id,
      propertyId: i.properties.id,
      isDemo: i.properties.is_demo,
      channel: "instagram",
      threadId: m.senderId,
      identifiers: { ig_user_id: m.senderId },
      externalId: `ig:${m.mid}`,
      sentAt: m.sentAt,
      text: m.text,
    });
    if (r.duplicate) continue;
    messages++;
    toReply.push({ conversationId: r.conversationId, messageId: r.messageId });
  }
  return { messages, toReply, toTranscribe: [] as string[] };
}

/** Procesa un aviso guardado. Si falla, queda sin marcar y la tarea de cada 5 minutos lo reintenta. */
export async function processStoredInstagramEvent(db: Db, eventId: string) {
  const { data: ev, error } = await db
    .from("webhook_events")
    .select("id, payload, processed_at")
    .eq("id", eventId)
    .single();
  if (error) throw new Error(`aviso de Instagram: ${error.message}`);
  if (ev.processed_at) return null;
  const mark = (change: { processed_at?: string; error?: string }) =>
    db.from("webhook_events").update(change).eq("id", ev.id);
  try {
    const result = await processInstagramPayload(db, ev.payload);
    await mark({ processed_at: new Date().toISOString() });
    return result;
  } catch (err) {
    await mark({
      error: err instanceof Error ? err.message.slice(0, 1000) : "Error",
    });
    throw err;
  }
}
