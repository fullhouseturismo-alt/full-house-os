// Cada hora: cierra el día anterior de los alojamientos que ya pasaron las 3:00 de su zona y
// todavía no lo hicieron.
import * as Sentry from "@sentry/nextjs";
import { logger, schedules } from "@trigger.dev/sdk";
import { runPendingCloses, runRetention } from "@/integrations/daily-close";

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

// Cada hora, aparte del cierre: borra fichas vencidas y archivos sueltos aunque el hotel no use el
// cierre automático o el cierre haya fallado.
export const guestRetentionTask = schedules.task({
  id: "guest-retention",
  cron: "35 * * * *",
  maxDuration: 300,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const r = await runRetention();
    if (r.failed.length)
      Sentry.captureMessage(
        "guest-retention: no se pudieron borrar fichas vencidas",
        {
          level: "error",
          tags: { area: "guest-retention" },
          extra: { properties: r.failed },
        },
      );
    logger.info("Retención de fichas", {
      purged: r.purged,
      files: r.files,
      failed: r.failed.length,
    });
    return r;
  },
});
