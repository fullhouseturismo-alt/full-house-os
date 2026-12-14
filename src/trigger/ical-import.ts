// Cada 15 minutos: baja los calendarios iCal de importación de cada unidad y los convierte en
// bloqueos (alta, cambio de fechas, baja). Un calendario que falla no frena a los demás: queda
// el error en ical_feeds.last_error y en Sentry. Los choques con reservas propias generan alerta.
import * as Sentry from "@sentry/nextjs";
import { logger, schedules } from "@trigger.dev/sdk";
import { syncIcalFeeds } from "@/domain/channels/ical-sync";
import { icalFetcher } from "@/integrations/ical";
import { overbookingNotices } from "@/integrations/overbooking-notices";
import { createServiceClient } from "@/lib/supabase/service";

export async function runIcalImport() {
  const db = createServiceClient();
  const results = await syncIcalFeeds(db, {
    fetchCalendar: icalFetcher(),
    notices: overbookingNotices(db),
  });
  const failed = results.filter((r) => !r.ok);
  for (const f of failed)
    Sentry.captureMessage("ical-import: calendario con error", {
      level: "warning",
      tags: { area: "ical-import" },
      extra: { feedId: f.feedId, error: f.ok ? null : f.error },
    });
  const summary = {
    feeds: results.length,
    failed: failed.length,
    clashes: results.reduce((n, r) => n + (r.ok ? r.clashes : 0), 0),
  };
  logger.info("Importación iCal", summary);
  return summary;
}

export const icalImportTask = schedules.task({
  id: "ical-import",
  cron: "*/15 * * * *",
  maxDuration: 600,
  queue: { concurrencyLimit: 1 },
  run: async () => runIcalImport(),
});
