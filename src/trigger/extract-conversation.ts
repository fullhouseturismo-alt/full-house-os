// Tarea "extract-conversation": lee la charla con el modelo rápido y actualiza oportunidad,
// ficha del huésped, puntaje de lead y resumen. Se encola después de cada turno del vendedor y
// tras mensajes entrantes (con demora, para juntar varios). Si ya llegó otro mensaje, termina
// sin hacer nada: lo hace la ejecución encolada por el último.
import { logger, task } from "@trigger.dev/sdk";
import { extractConversation } from "@/ai/extract/conversation";
import { createServiceClient } from "@/lib/supabase/service";

export type ExtractJob = { conversationId: string; messageId: string };

export const extractConversationTask = task({
  id: "extract-conversation",
  maxDuration: 120,
  retry: { maxAttempts: 2 },
  run: async (payload: ExtractJob) => {
    const db = createServiceClient();
    const { data: last } = await db
      .from("messages")
      .select("id")
      .eq("conversation_id", payload.conversationId)
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last && last.id !== payload.messageId) {
      logger.info("Extracción salteada: hay un mensaje más nuevo", payload);
      return { status: "skipped", reason: "superseded" } as const;
    }
    const outcome = await extractConversation(db, payload.conversationId);
    logger.info("Extracción de la conversación", { ...payload, outcome });
    return outcome;
  },
});
