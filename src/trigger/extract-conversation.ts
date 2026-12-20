// Tarea "extract-conversation": lee la charla con el modelo rápido y actualiza oportunidad,
// ficha del huésped, puntaje de lead y resumen. Se encola después de cada turno del vendedor y
// tras mensajes entrantes (con demora, para juntar varios). Si ya llegó otro mensaje, termina
// sin hacer nada: lo hace la ejecución encolada por el último.
import { logger, task } from "@trigger.dev/sdk";
import { detectGuestRequests } from "@/ai/concierge/detect";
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
    // Si está alojado y pidió algo, primero la tarea: es lo que más apura.
    const requests = await detectGuestRequests(
      db,
      payload.conversationId,
    ).catch((err: unknown) => {
      logger.error("Pedidos de la charla", { ...payload, error: String(err) });
      return null;
    });
    if (requests?.status === "done")
      logger.info("Pedidos de la charla", requests);
    const outcome = await extractConversation(db, payload.conversationId);
    logger.info("Extracción de la conversación", { ...payload, outcome });
    return outcome;
  },
});
