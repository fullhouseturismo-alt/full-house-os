// Procesa un cuerpo de webhook de WhatsApp ya guardado en webhook_events: identifica el
// alojamiento por phone_number_id, baja audios e imágenes, guarda cada mensaje por el camino
// único del dominio y aplica los estados de los mensajes salientes.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { ingestMessage } from "@/domain/messaging/inbound";
import { applyStatus } from "@/domain/messaging/status";
import { storeMedia, type WhatsAppIntegration } from "./client";
import { parseWebhook } from "./webhook";

type Db = SupabaseClient<Database>;

type IntegrationWithProperty = WhatsAppIntegration & {
  properties: { id: string; is_demo: boolean } | null;
};

async function integrationFor(
  db: Db,
  phoneNumberId: string,
): Promise<IntegrationWithProperty | null> {
  const { data } = await db
    .from("integrations")
    .select(
      "id, org_id, property_id, external_ids, secret_id, properties(id, is_demo)",
    )
    .eq("provider", "whatsapp")
    .eq("external_ids->>phone_number_id", phoneNumberId)
    .neq("status", "disconnected")
    .limit(1);
  return (data?.[0] as IntegrationWithProperty | undefined) ?? null;
}

export type ProcessResult = {
  messages: number;
  duplicates: number;
  statuses: number;
  unknownNumbers: string[];
  toTranscribe: string[];
};

export async function processWhatsAppPayload(
  db: Db,
  body: unknown,
): Promise<ProcessResult> {
  const { messages, statuses } = parseWebhook(body);
  const result: ProcessResult = {
    messages: 0,
    duplicates: 0,
    statuses: 0,
    unknownNumbers: [],
    toTranscribe: [],
  };
  const cache = new Map<string, IntegrationWithProperty | null>();
  const integration = async (pid: string) => {
    if (!cache.has(pid)) cache.set(pid, await integrationFor(db, pid));
    return cache.get(pid) ?? null;
  };

  for (const m of messages) {
    const i = await integration(m.phoneNumberId);
    if (!i?.properties) {
      result.unknownNumbers.push(m.phoneNumberId);
      continue;
    }
    const media = m.media
      ? {
          kind: m.media.kind,
          mime: m.media.mime,
          ...(await storeMedia(db, i, m.media.id, m.media.mime)),
        }
      : null;
    const r = await ingestMessage(db, {
      orgId: i.org_id,
      propertyId: i.properties.id,
      isDemo: i.properties.is_demo,
      channel: "whatsapp",
      threadId: m.waId,
      identifiers: { wa_id: m.waId, phone: `+${m.waId}` },
      profileName: m.profileName,
      externalId: m.wamid,
      sentAt: m.sentAt,
      text: m.text ?? (m.media ? null : `[${m.type}]`),
      media,
      referral: m.referral,
    });
    if (r.duplicate) {
      result.duplicates++;
      continue;
    }
    result.messages++;
    if (r.needsTranscription) result.toTranscribe.push(r.messageId);
  }

  for (const s of statuses) {
    if (
      await applyStatus(db, {
        externalId: s.wamid,
        status: s.status,
        errorCode: s.errorCode,
        errorTitle: s.errorTitle,
      })
    ) {
      result.statuses++;
    }
  }
  return result;
}

/** Procesa un evento guardado y deja la marca de procesado o el error. */
export async function processStoredEvent(
  db: Db,
  eventId: string,
): Promise<ProcessResult | null> {
  const { data: ev } = await db
    .from("webhook_events")
    .select("id, payload, processed_at")
    .eq("id", eventId)
    .single();
  if (!ev || ev.processed_at) return null;
  try {
    const result = await processWhatsAppPayload(db, ev.payload);
    await db
      .from("webhook_events")
      .update({
        processed_at: new Date().toISOString(),
        error: result.unknownNumbers.length
          ? `Número sin alojamiento: ${result.unknownNumbers.join(", ")}`
          : null,
      })
      .eq("id", ev.id);
    return result;
  } catch (err) {
    await db
      .from("webhook_events")
      .update({
        error:
          err instanceof Error
            ? err.message.slice(0, 1000)
            : "Error desconocido",
      })
      .eq("id", ev.id);
    throw err;
  }
}

export async function storeWebhookEvent(
  db: Db,
  provider: string,
  externalId: string,
  payload: NonNullable<Json>,
): Promise<{ id: string; duplicate: false } | { duplicate: true }> {
  const { data, error } = await db
    .from("webhook_events")
    .insert({ provider, external_id: externalId, payload })
    .select("id")
    .single();
  if (error?.code === "23505") return { duplicate: true };
  if (error) throw error;
  return { id: data.id, duplicate: false };
}
