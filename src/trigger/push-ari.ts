// Envío de disponibilidad, tarifas y restricciones a Channex.
// - push-ari: cada minuto (una corrida por vez) revisa el outbox cada 6 segundos durante casi
//   todo el minuto y despacha los pedidos `channex_ari` agrupados por alojamiento. Así un cambio
//   llega a Channex en segundos sin pasarse del límite (lo controla dispatchAriOutbox).
// - channex-full-sync: cada noche, envío completo (FULL_SYNC_DAYS días) de cada alojamiento
//   conectado, con una pausa entre alojamientos como pide Channex. Una vez cada 24 horas.
import * as Sentry from "@sentry/nextjs";
import { logger, queue, schedules, wait } from "@trigger.dev/sdk";
import { dispatchAriOutbox, fullSync } from "@/domain/channels/channex-push";
import { channexApi, channexMode } from "@/integrations/channex";
import { createServiceClient } from "@/lib/supabase/service";
import { strictReads } from "@/lib/supabase/strict-reads";

// Al cargar las tareas se ve con qué Channex trabajan (solo el modo, nunca la clave).
console.log(`[channex] modo: ${channexMode()}`);

const ariQueue = queue({ name: "channex-ari", concurrencyLimit: 1 });

const LOOPS = 9;

export const pushAriTask = schedules.task({
  id: "push-ari",
  cron: "* * * * *",
  queue: ariQueue,
  maxDuration: 120,
  run: async () => {
    const db = strictReads(createServiceClient());
    const { count } = await db
      .from("channel_connections")
      .select("id", { count: "exact", head: true })
      .eq("provider", "channex")
      .eq("status", "active");
    if (!count) return { skipped: "sin conexiones activas de Channex" };
    const { client } = channexApi();
    const totals = { rows: 0, sent: 0, failed: 0, deferred: 0, skipped: 0 };
    for (let i = 0; i < LOOPS; i++) {
      try {
        const s = await dispatchAriOutbox(db, client);
        totals.rows += s.rows;
        totals.sent += s.sent;
        totals.failed += s.failed;
        totals.deferred += s.deferred;
        totals.skipped += s.skipped;
      } catch (err) {
        Sentry.captureException(err, { tags: { area: "channex-ari" } });
        logger.error("push-ari falló", {
          err: err instanceof Error ? err.message : String(err),
        });
      }
      if (i < LOOPS - 1) await wait.for({ seconds: 6 });
    }
    return totals;
  },
});

export const channexFullSyncTask = schedules.task({
  id: "channex-full-sync",
  cron: { pattern: "30 3 * * *", timezone: "America/Argentina/Buenos_Aires" },
  queue: ariQueue,
  maxDuration: 1800,
  run: async () => {
    const db = strictReads(createServiceClient());
    const { client } = channexApi();
    const { data: conns } = await db
      .from("channel_connections")
      .select("property_id")
      .eq("provider", "channex")
      .eq("status", "active");
    const results: { propertyId: string; status: string }[] = [];
    for (const [i, c] of (conns ?? []).entries()) {
      if (i > 0) await wait.for({ seconds: 6 });
      try {
        const r = await fullSync(db, client, c.property_id);
        results.push({ propertyId: c.property_id, status: r.status });
      } catch (err) {
        Sentry.captureException(err, {
          tags: { area: "channex-full-sync" },
          extra: { propertyId: c.property_id },
        });
        results.push({ propertyId: c.property_id, status: "failed" });
      }
    }
    return results;
  },
});
