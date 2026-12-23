// Cada 5 minutos: webhooks guardados (WhatsApp, Instagram, Mercado Pago y Resend) que no se terminaron de procesar (la función se cortó,
// error pasajero) se vuelven a procesar. Como cada mensaje se guarda una sola vez, repetir es seguro.
import { logger, schedules } from "@trigger.dev/sdk";
import { processStoredMercadoPagoEvent } from "@/integrations/mercadopago/webhook";
import { processStoredResendEvent } from "@/integrations/resend/webhook";
import { processStoredInstagramEvent } from "@/integrations/instagram/process";
import { processStoredEvent } from "@/integrations/whatsapp/process";
import { createServiceClient } from "@/lib/supabase/service";
import { afterInbound } from "./enqueue";

export const reprocessWebhooks = schedules.task({
  id: "reprocess-webhooks",
  cron: "*/5 * * * *",
  maxDuration: 240,
  run: async () => {
    const db = createServiceClient();
    const now = Date.now();
    const { data: pending } = await db
      .from("webhook_events")
      .select("id, provider")
      .in("provider", ["whatsapp", "instagram", "mercadopago", "resend"])
      .is("processed_at", null)
      .lt("received_at", new Date(now - 2 * 60_000).toISOString())
      .gt("received_at", new Date(now - 24 * 3_600_000).toISOString())
      .order("received_at")
      .limit(50);
    let done = 0;
    for (const ev of pending ?? []) {
      try {
        if (ev.provider === "mercadopago") {
          await processStoredMercadoPagoEvent(db, ev.id);
        } else if (ev.provider === "resend") {
          await processStoredResendEvent(db, ev.id);
        } else {
          const result =
            ev.provider === "instagram"
              ? await processStoredInstagramEvent(db, ev.id)
              : await processStoredEvent(db, ev.id);
          if (result) await afterInbound(db, result);
        }
        done++;
      } catch (err) {
        logger.error("No se pudo reprocesar", {
          id: ev.id,
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { pending: pending?.length ?? 0, done };
  },
});
