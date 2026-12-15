// Cada hora: cierra el día anterior de los alojamientos que ya pasaron las 3:00 de su zona y
// todavía no lo hicieron.
import * as Sentry from "@sentry/nextjs";
import { logger, schedules } from "@trigger.dev/sdk";
import { runPendingCloses } from "@/integrations/daily-close";

export async function runDailyCloses() {
  const results = await runPendingCloses();
  for (const r of results)
    if (r.status === "failed")
      Sentry.captureMessage("daily-close: falló el cierre", {
        level: "error",
        tags: { area: "daily-close" },
        extra: { propertyId: r.propertyId, date: r.date, error: r.error },
      });
  const summary = {
    done: results.filter((r) => r.status === "done").length,
    failed: results.filter((r) => r.status === "failed").length,
    skipped: results.filter((r) => r.status === "skipped").length,
  };
  logger.info("Cierre diario", summary);
  return summary;
}

export const dailyCloseTask = schedules.task({
  id: "daily-close",
  cron: "5 * * * *",
  maxDuration: 600,
  queue: { concurrencyLimit: 1 },
  run: async () => runDailyCloses(),
});
