// Cada 5 minutos: arranca las campañas de email que llegaron a su hora y sigue con las que están
// saliendo, de a poco y sin pasar el tope del día. De a una corrida, para no contar dos veces el tope.
import { logger, schedules } from "@trigger.dev/sdk";
import { runDueCampaigns } from "@/integrations/email-campaigns";
import { createServiceClient } from "@/lib/supabase/service";

export const sendEmailCampaigns = schedules.task({
  id: "send-email-campaigns",
  cron: "*/5 * * * *",
  maxDuration: 900,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const results = await runDueCampaigns(createServiceClient());
    if (results.length) logger.info("Campañas de email", { results });
    return { campaigns: results.length };
  },
});
