// Tarea process-mercadopago-event: procesa una notificación de Mercado Pago guardada (consulta la
// orden a la API y corre el flujo de seña). Reintenta con espera exponencial; los errores van a
// Sentry con el id del evento.
import * as Sentry from "@sentry/nextjs";
import { logger, task, tasks } from "@trigger.dev/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { processStoredMercadoPagoEvent } from "@/integrations/mercadopago/webhook";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { triggerAvailable } from "./enqueue";

export const processMercadoPagoEventTask = task({
  id: "process-mercadopago-event",
  maxDuration: 120,
  retry: {
    maxAttempts: 6,
    factor: 2,
    minTimeoutInMs: 2_000,
    maxTimeoutInMs: 120_000,
  },
  run: async ({ eventId }: { eventId: string }) => {
    const outcome = await processStoredMercadoPagoEvent(
      createServiceClient(),
      eventId,
    );
    logger.info("Notificación de Mercado Pago", { eventId, outcome });
    return outcome;
  },
});

/** Encola el procesamiento; sin Trigger.dev lo hace en el momento (dentro de after()). */
export async function enqueueMercadoPagoEvent(
  db: SupabaseClient<Database>,
  eventId: string,
): Promise<"queued" | "inline"> {
  if (triggerAvailable()) {
    try {
      await tasks.trigger<typeof processMercadoPagoEventTask>(
        "process-mercadopago-event",
        { eventId },
        { idempotencyKey: `mp-event-${eventId}` },
      );
      return "queued";
    } catch {
      // sigue abajo
    }
  }
  try {
    await processStoredMercadoPagoEvent(db, eventId);
  } catch (err) {
    Sentry.captureException(err, {
      tags: { area: "mercadopago-webhook" },
      extra: { eventId },
    });
  }
  return "inline";
}
