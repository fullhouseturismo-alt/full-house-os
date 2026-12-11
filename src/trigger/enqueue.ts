// Encolar tareas desde la app. Si Trigger.dev no está disponible (sin clave, caído, o en Vercel
// con la clave de desarrollo, que solo atiende quien corre "trigger dev"), la transcripción se
// hace en el momento para que el audio no quede sin texto.
import { tasks } from "@trigger.dev/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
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
