// Tarea transcribe-audio: baja el audio del espacio "media", lo transcribe con ElevenLabs,
// guarda el texto en el mensaje y registra audio_transcribed.
import { logger, task } from "@trigger.dev/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import { transcribeAudio } from "@/integrations/elevenlabs/stt";
import type { Database, Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { enqueueSellerReply, latestInbound } from "./enqueue";

type Db = SupabaseClient<Database>;

export async function transcribeMessage(
  db: Db,
  messageId: string,
): Promise<{ text: string } | null> {
  const { data: msg } = await db
    .from("messages")
    .select(
      "id, org_id, meta, media_path, media_type, transcript, sent_at, conversations(property_id, guest_id, channel)",
    )
    .eq("id", messageId)
    .single();
  if (!msg || msg.media_type !== "audio" || !msg.media_path) return null;
  if (msg.transcript) return { text: msg.transcript };

  const { data: file, error } = await db.storage
    .from("media")
    .download(msg.media_path);
  if (error || !file) throw error ?? new Error("No se encontró el audio");
  const result = await transcribeAudio(
    file,
    msg.media_path.split("/").pop() ?? "audio.ogg",
  );

  await db
    .from("messages")
    .update({
      transcript: result.text,
      ...(result.doubtful
        ? {
            meta: {
              ...(msg.meta as Record<string, Json>),
              transcript_doubtful: true,
            },
          }
        : {}),
    })
    .eq("id", msg.id);
  await track(db, {
    orgId: msg.org_id,
    propertyId: msg.conversations?.property_id ?? null,
    guestId: msg.conversations?.guest_id ?? null,
    name: "audio_transcribed",
    dedupKey: `stt:${msg.id}`,
    source: "system",
    channel: msg.conversations?.channel ?? null,
    properties: {
      message_id: msg.id,
      model: result.model,
      simulated: result.simulated,
      doubtful: result.doubtful,
      chars: result.text.length,
    },
  });
  return { text: result.text };
}

export const transcribeAudioTask = task({
  id: "transcribe-audio",
  maxDuration: 300,
  retry: { maxAttempts: 4 },
  run: async (payload: { messageId: string }) => {
    const result = await transcribeMessage(
      createServiceClient(),
      payload.messageId,
    );
    // Con el audio ya transcripto, el vendedor puede responder.
    const db = createServiceClient();
    const { data: msg } = await db.from("messages").select("conversation_id").eq("id", payload.messageId).maybeSingle();
    const job = msg ? await latestInbound(db, msg.conversation_id) : null;
    if (job) await enqueueSellerReply(db, job, "-stt");
    logger.info("Audio transcripto", {
      messageId: payload.messageId,
      chars: result?.text.length ?? 0,
    });
    return result;
  },
});
