// Cada 15 minutos: lee las reservas de Pxsol (hoy simuladas, PXSOL_MODE=mock) de los hoteles en
// transición y las vuelve bloqueos. Actualiza channel_connections.last_pull_at, que es lo que
// mira availability() para marcar la disponibilidad como verificada.
import * as Sentry from "@sentry/nextjs";
import { logger, schedules } from "@trigger.dev/sdk";
import { syncPxsol } from "@/domain/channels/pxsol-sync";
import { overbookingNotices } from "@/integrations/overbooking-notices";
import { pxsolFor } from "@/integrations/pxsol";
import { createServiceClient } from "@/lib/supabase/service";

export async function runPxsolPull() {
  const db = createServiceClient();
  const results = await syncPxsol(db, {
    readerFor: (propertyId, roomTypeIds) =>
      pxsolFor(db, propertyId, roomTypeIds),
    notices: overbookingNotices(db),
  });
  for (const r of results)
    if (!r.ok)
      Sentry.captureMessage("pxsol-pull: error de lectura", {
        level: "warning",
        tags: { area: "pxsol-pull" },
        extra: { propertyId: r.propertyId, error: r.error },
      });
  const summary = {
    properties: results.length,
    failed: results.filter((r) => !r.ok).length,
    clashes: results.reduce((n, r) => n + (r.ok ? r.clashes : 0), 0),
  };
  logger.info("Lectura de Pxsol", summary);
  return summary;
}

export const pxsolPullTask = schedules.task({
  id: "pxsol-pull",
  cron: "*/15 * * * *",
  maxDuration: 300,
  queue: { concurrencyLimit: 1 },
  run: async () => runPxsolPull(),
});
