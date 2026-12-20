// Viaje del huésped: cada minuto inscribe las reservas nuevas y manda los pasos que ya tocan. Corre
// cada minuto para que el modo acelerado (días como minutos) se vea en orden; en modo normal casi
// todas las vueltas no encuentran nada para hacer.
import { logger, schedules } from "@trigger.dev/sdk";
import { runJourneys } from "@/integrations/journeys";
import { createServiceClient } from "@/lib/supabase/service";

export const guestJourneys = schedules.task({
  id: "guest-journeys",
  cron: "* * * * *",
  maxDuration: 120,
  run: async () => {
    const result = await runJourneys(createServiceClient());
    if (result.enrolled || result.processed.failed)
      logger.info("Viajes", result);
    return result;
  },
});
