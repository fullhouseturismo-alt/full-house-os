// Pauta en segundo plano. 04:00: públicos de retargeting. 05:30: números de ayer y de los últimos 7
// días, y después la atribución. 07:30: segundo intento de las cuentas que fallaron.
import * as Sentry from "@sentry/nextjs";
import { logger, schedules } from "@trigger.dev/sdk";
import { ingestAds } from "@/integrations/ads-ingest";
import { refreshAds, reportIngest } from "@/integrations/ads-refresh";
import { syncAudiences } from "@/integrations/audiences-sync";
import { createServiceClient } from "@/lib/supabase/service";

const timezone = "America/Argentina/Buenos_Aires";
const count = (list: readonly { status: string }[]) =>
  list.reduce<Record<string, number>>((n, r) => {
    n[r.status] = (n[r.status] ?? 0) + 1;
    return n;
  }, {});

export const syncCustomAudiencesTask = schedules.task({
  id: "sync-custom-audiences",
  cron: { pattern: "0 4 * * *", timezone },
  maxDuration: 900,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const results = await syncAudiences(createServiceClient());
    for (const r of results)
      if (r.status === "failed")
        Sentry.captureMessage("sync-custom-audiences: falló un público", {
          level: "error",
          tags: { area: "pauta" },
          extra: { audienceId: r.audienceId, error: r.error },
          fingerprint: ["sync-custom-audiences", r.audienceId],
        });
    const summary = count(results);
    logger.info("Públicos de retargeting", summary);
    return summary;
  },
});

export const ingestAdsTask = schedules.task({
  id: "ingest-ads",
  cron: { pattern: "30 5 * * *", timezone },
  maxDuration: 3600,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const r = await refreshAds(createServiceClient());
    const summary = { accounts: count(r.accounts), attribution: r.attribution };
    logger.info("Pauta", summary);
    return summary;
  },
});

export const retryAdsTask = schedules.task({
  id: "ingest-ads-retry",
  cron: { pattern: "30 7 * * *", timezone },
  maxDuration: 3600,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const results = await ingestAds(createServiceClient(), {
      onlyFailed: true,
    });
    reportIngest(results);
    return count(results);
  },
});
