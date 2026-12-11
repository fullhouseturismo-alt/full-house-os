// Encolar tareas desde la app. Si Trigger.dev no está disponible (sin clave, caído, o en Vercel
// con la clave de desarrollo, que solo atiende quien corre "trigger dev"), la transcripción se
// hace en el momento para que el audio no quede sin texto.
import * as Sentry from "@sentry/nextjs";
import { tasks } from "@trigger.dev/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { sellerReplyTask } from "./seller-reply";
import type { transcribeAudioTask } from "./transcribe-audio";

function triggerAvailable(): boolean {
  const key = process.env.TRIGGER_SECRET_KEY;
  if (!key || process.env.TRANSCRIBE_INLINE === "1") return false;
  if (process.env.VERCEL === "1" && key.startsWith("tr_dev_")) return false;
  return true;
}

export async function enqueueTranscription(
  db: SupabaseClient<Database>,
  messageId: string,
): Promise<"queued" | "inline"> {
  if (triggerAvailable()) {
    try {
      await tasks.trigger<typeof transcribeAudioTask>(
        "transcribe-audio",
        { messageId },
        { idempotencyKey: `stt-${messageId}` },
      );
      return "queued";
    } catch {
      // sigue abajo
    }
  }
  const { transcribeMessage } = await import("./transcribe-audio");
  await transcribeMessage(db, messageId);
  return "inline";
}

export type InboundJob = { conversationId: string; messageId: string };

/**
 * Pide respuesta del vendedor para un mensaje entrante. Con Trigger.dev, la tarea espera y agrupa;
 * sin Trigger.dev (por ejemplo en Vercel con la clave de desarrollo) espera acá mismo, dentro de
 * after(), con esperas más cortas para no pasar el límite de la función.
 */
export async function enqueueSellerReply(
  db: SupabaseClient<Database>,
  job: InboundJob,
  keySuffix = "",
): Promise<"queued" | "inline" | "off"> {
  if (process.env.SELLER_MODE === "off") return "off";
  if (triggerAvailable()) {
    try {
      await tasks.trigger<typeof sellerReplyTask>("seller-reply", job, {
        idempotencyKey: `seller-${job.messageId}${keySuffix}`,
      });
      return "queued";
    } catch {
      // sigue abajo
    }
  }
  const { runSellerTurn } = await import("@/ai/seller/reply");
  const wait = Math.min(Number(process.env.SELLER_INLINE_DEBOUNCE_SECONDS ?? 6), 10);
  await new Promise((r) => setTimeout(r, Math.max(0, wait) * 1000));
  const outcome = await runSellerTurn(db, job.conversationId, { triggerMessageId: job.messageId, maxDelaySeconds: 5 });
  console.log("seller-reply en el momento", job.conversationId, JSON.stringify(outcome).slice(0, 300));
  if (outcome.status === "failed") Sentry.captureMessage(`seller-reply: ${outcome.reason}`, { tags: { area: "seller-reply" } });
  return "inline";
}

/** Último mensaje entrante de la conversación (para responder después de transcribir). */
export async function latestInbound(db: SupabaseClient<Database>, conversationId: string): Promise<InboundJob | null> {
  const { data } = await db
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .eq("direction", "in")
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? { conversationId, messageId: data.id } : null;
}

/**
 * Después de guardar mensajes entrantes: transcribir audios y pedir respuesta al vendedor (una
 * por conversación, por el último mensaje). Un audio que se transcribe en cola dispara la
 * respuesta cuando termina la transcripción.
 */
export async function afterInbound(
  db: SupabaseClient<Database>,
  r: { toTranscribe: string[]; toReply: InboundJob[] },
): Promise<void> {
  const waitingQueue = new Set<string>();
  for (const id of r.toTranscribe) {
    const how = await enqueueTranscription(db, id).catch(() => "inline" as const);
    if (how === "queued") waitingQueue.add(id);
  }
  const last = new Map<string, InboundJob>();
  for (const job of r.toReply) last.set(job.conversationId, job);
  const conversationsWaiting = new Set(r.toReply.filter((j) => waitingQueue.has(j.messageId)).map((j) => j.conversationId));
  await Promise.all(
    [...last.values()]
      .filter((job) => !conversationsWaiting.has(job.conversationId))
      .map((job) =>
        enqueueSellerReply(db, job).catch((err: unknown) => {
          console.error("seller-reply falló", job, err);
          Sentry.captureException(err, { tags: { area: "seller-reply" }, extra: job });
          return "off" as const;
        }),
      ),
  );
}
