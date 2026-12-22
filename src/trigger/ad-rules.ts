// Pauta automatizada. "evaluate-ad-rules" (cada hora) revisa las reglas; en modo prueba solo anota.
// "continue-ad-uploads" (cada 5 minutos) sigue los videos que Meta estaba procesando y los deja en pausa.
import { logger, schedules } from "@trigger.dev/sdk";
import { continueUploads } from "@/integrations/ad-publish";
import { evaluateAdRules } from "@/integrations/ad-rules";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createServiceClient } from "@/lib/supabase/service";

export const evaluateAdRulesTask = schedules.task({
  id: "evaluate-ad-rules",
  cron: {
    pattern: "15 * * * *",
    timezone: "America/Argentina/Buenos_Aires",
  },
  maxDuration: 900,
  queue: { concurrencyLimit: 1 },
  run: async (payload) => {
    const db = createServiceClient();
    const { data, error } = await fetchAllPages((a, b) =>
      db
        .from("automation_rules")
        .select("id, property_id")
        .eq("active", true)
        .order("id")
        .range(a, b),
    );
    if (error) throw error;
    const ids = [...new Set(data.flatMap((r) => r.property_id ?? []))];
    let failed = 0;
    for (const propertyId of ids) {
      try {
        const result = await evaluateAdRules(db, propertyId, {
          now: payload.timestamp,
        });
        logger.info("Reglas de pauta", { propertyId, result });
      } catch (err) {
        failed++;
        logger.error("Reglas de pauta: falló un alojamiento", {
          propertyId,
          error: err instanceof Error ? err.message : "error",
        });
      }
    }
    if (failed)
      throw new Error(
        `reglas: falló en ${failed} de ${ids.length} alojamientos`,
      );
    return { properties: ids.length };
  },
});

export const continueAdUploadsTask = schedules.task({
  id: "continue-ad-uploads",
  cron: "*/5 * * * *",
  maxDuration: 600,
  queue: { concurrencyLimit: 1 },
  run: async () => {
    const list = await continueUploads(createServiceClient());
    if (list.length) logger.info("Anuncios en proceso", { list });
    return { looked: list.length };
  },
});
