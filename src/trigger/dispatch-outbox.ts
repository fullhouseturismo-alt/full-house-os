// dispatch-outbox: cada minuto manda las conversiones pendientes a Meta, Google, TikTok y GA4.
// Una corrida por vez. Lo que queda sin salir se avisa en Sentry y se ve en la pantalla Conversiones.
// Los cambios de canales (`channex_ari`) tienen su propia tarea: push-ari.
import { queue, schedules } from "@trigger.dev/sdk";
import { dispatchConversions } from "@/domain/conversions/dispatch";
import { alertDead, conversionPorts } from "@/integrations/conversions";
import { createServiceClient } from "@/lib/supabase/service";

const PER_RUN = 50;

export const dispatchOutboxTask = schedules.task({
  id: "dispatch-outbox",
  cron: "* * * * *",
  queue: queue({ name: "dispatch-outbox", concurrencyLimit: 1 }),
  maxDuration: 300,
  run: async () => {
    const db = createServiceClient();
    const ports = conversionPorts(db);
    const totals = { taken: 0, sent: 0, skipped: 0, retry: 0, dead: 0 };
    // Si hay cola, hasta 5 lotes por minuto.
    for (let i = 0; i < 5; i++) {
      const t = await dispatchConversions(db, ports, {
        limit: PER_RUN,
        onDead: alertDead,
      });
      for (const k of Object.keys(totals) as (keyof typeof totals)[])
        totals[k] += t[k];
      if (t.taken < PER_RUN) break;
    }
    return totals;
  },
});
