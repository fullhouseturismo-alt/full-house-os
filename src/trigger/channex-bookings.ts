// Reservas de Channex en segundo plano.
// - process-channex-event: procesa un aviso guardado del webhook (pide la revisión, la aplica por
//   el candado y confirma la recepción). De a una por vez, para que dos revisiones de la misma
//   reserva no se pisen. Reintenta con espera exponencial; errores a Sentry con el id del evento.
// - channex-booking-pull: cada 2 minutos, lectura de respaldo del feed de revisiones sin confirmar
//   y reproceso de avisos guardados que quedaron sin terminar.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logger, queue, schedules, task, tasks } from "@trigger.dev/sdk";
import { channexApi } from "@/integrations/channex";
import { channexNotices } from "@/integrations/channex/notices";
import {
  processStoredChannexEvent,
  pullBookingFeed,
  PROVIDER,
} from "@/integrations/channex/webhook";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { triggerAvailable } from "./enqueue";

type Db = SupabaseClient<Database>;

const bookingsQueue = queue({ name: "channex-bookings", concurrencyLimit: 1 });

function deps(db: Db) {
  return { port: channexApi().client, notices: channexNotices(db) };
}

export const processChannexEventTask = task({
  id: "process-channex-event",
  queue: bookingsQueue,
  maxDuration: 120,
  retry: {
    maxAttempts: 6,
    factor: 2,
    minTimeoutInMs: 2_000,
    maxTimeoutInMs: 120_000,
  },
  run: async ({ eventId }: { eventId: string }) => {
    const db = createServiceClient();
    const outcome = await processStoredChannexEvent(db, eventId, deps(db));
    logger.info("Aviso de Channex", { eventId, outcome });
    return outcome;
  },
});

/** Encola el procesamiento; sin Trigger.dev lo hace en el momento (dentro de after()). */
export async function enqueueChannexEvent(
  db: Db,
  eventId: string,
): Promise<"queued" | "inline"> {
  if (triggerAvailable()) {
    try {
      await tasks.trigger<typeof processChannexEventTask>(
        "process-channex-event",
        { eventId },
        { idempotencyKey: `channex-event-${eventId}` },
      );
      return "queued";
    } catch {
      // sigue abajo
    }
  }
  try {
    await processStoredChannexEvent(db, eventId, deps(db));
  } catch (err) {
    Sentry.captureException(err, {
      tags: { area: "channex-webhook" },
      extra: { eventId },
    });
  }
  return "inline";
}

export const channexBookingPullTask = schedules.task({
  id: "channex-booking-pull",
  cron: "*/2 * * * *",
  queue: bookingsQueue,
  maxDuration: 240,
  run: async () => {
    const db = createServiceClient();
    const { count } = await db
      .from("channel_connections")
      .select("id", { count: "exact", head: true })
      .eq("provider", "channex")
      .eq("status", "active");
    if (!count) return { skipped: "sin conexiones activas de Channex" };
    const d = deps(db);

    // Avisos guardados que no se terminaron (función cortada, error pasajero, falta de mapeo).
    const now = Date.now();
    const { data: pending } = await db
      .from("webhook_events")
      .select("id")
      .eq("provider", PROVIDER)
      .is("processed_at", null)
      .lt("received_at", new Date(now - 2 * 60_000).toISOString())
      .gt("received_at", new Date(now - 24 * 3_600_000).toISOString())
      .order("received_at")
      .limit(50);
    let reprocessed = 0;
    for (const ev of pending ?? []) {
      try {
        await processStoredChannexEvent(db, ev.id, d);
        reprocessed++;
      } catch (err) {
        Sentry.captureException(err, {
          tags: { area: "channex-reprocess" },
          extra: { id: ev.id },
        });
      }
    }

    try {
      const pull = await pullBookingFeed(db, d);
      return { reprocessed, ...pull };
    } catch (err) {
      Sentry.captureException(err, { tags: { area: "channex-booking-pull" } });
      throw err;
    }
  },
});
