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
    const { data } = await db
      .from("integrations")
      .select("org_id, property_id, properties(id, is_demo)")
      .eq("provider", "instagram")
      .eq("external_ids->>ig_account_id", m.accountId)
      .limit(1);
    const i = data?.[0];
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
