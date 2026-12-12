// Tarea "seller-reply": espera unos segundos para juntar mensajes seguidos del huésped y corre
// un turno del vendedor IA. Si mientras esperaba llegó otro mensaje, termina sin responder:
// responde la ejecución disparada por el último. Después del turno pide la extracción de datos.
import { logger, task, wait } from "@trigger.dev/sdk";
import { runSellerTurn } from "@/ai/seller/reply";
import { createServiceClient } from "@/lib/supabase/service";
import { enqueueExtraction } from "./enqueue";

export function debounceSeconds(): number {
  const v = Number(process.env.SELLER_DEBOUNCE_SECONDS);
  return Number.isFinite(v) && v >= 0 ? v : 10;
}

export const sellerReplyTask = task({
  id: "seller-reply",
  maxDuration: 300,
  retry: { maxAttempts: 2 },
  run: async (payload: { conversationId: string; messageId: string }) => {
    await wait.for({ seconds: debounceSeconds() });
    const db = createServiceClient();
    const outcome = await runSellerTurn(db, payload.conversationId, { triggerMessageId: payload.messageId });
    logger.info("Turno del vendedor", { ...payload, outcome });
    if (outcome.status !== "skipped" || outcome.reason !== "superseded")
      await enqueueExtraction(db, payload.conversationId).catch((err: unknown) =>
        logger.error("No se pudo pedir la extracción", { error: String(err) }),
      );
    return outcome;
  },
});
