// Cada 5 minutos avisa al encargado de los pedidos y arreglos que pasaron su hora objetivo.
import { logger, schedules } from "@trigger.dev/sdk";
import { runTaskAlerts } from "@/integrations/task-alerts";
import { createServiceClient } from "@/lib/supabase/service";

export const taskAlerts = schedules.task({
  id: "task-alerts",
  cron: "*/5 * * * *",
  maxDuration: 120,
  run: async () => {
    const r = await runTaskAlerts(createServiceClient());
    if (r.notified) logger.info("Tareas vencidas", r);
    return r;
  },
});
