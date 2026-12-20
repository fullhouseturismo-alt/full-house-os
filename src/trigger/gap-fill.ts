// Fechas flojas: corre cada hora y en cada alojamiento actúa solo a las 7 de la mañana de su zona
// horaria. Deja propuestas de campaña para aprobar en "Contacto y viaje", nunca manda solo.
import { logger, schedules } from "@trigger.dev/sdk";
import { runDailyGapScan } from "@/integrations/gap-fill";
import { createServiceClient } from "@/lib/supabase/service";

export const gapFill = schedules.task({
  id: "gap-fill",
  cron: "0 * * * *",
  maxDuration: 300,
  run: async () => {
    const result = await runDailyGapScan(createServiceClient());
    if (Object.keys(result).length) logger.info("Fechas flojas", result);
    return result;
  },
});
