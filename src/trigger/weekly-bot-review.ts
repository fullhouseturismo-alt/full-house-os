// Tarea programada "weekly-bot-review": los lunes a las 9 (hora de Argentina) revisa, por cada
// alojamiento, las correcciones y las preguntas sin respuesta de la semana y deja sugerencias
// para aprobar en la pantalla Asistente. Nada se aplica solo.
import { logger, schedules } from "@trigger.dev/sdk";
import { runWeeklyReview } from "@/ai/learning/weekly-review";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createServiceClient } from "@/lib/supabase/service";

export const weeklyBotReviewTask = schedules.task({
  id: "weekly-bot-review",
  cron: {
    pattern: "0 9 * * 1",
    timezone: "America/Argentina/Buenos_Aires",
  },
  maxDuration: 900,
  run: async (payload) => {
    const db = createServiceClient();
    const { data: properties } = await fetchAllPages((a, b) =>
      db
        .from("properties")
        .select("id, org_id")
        .order("created_at")
        .order("id")
        .range(a, b),
    );
    const results: Record<string, string> = {};
    for (const p of properties ?? []) {
      const outcome = await runWeeklyReview(db, p, { now: payload.timestamp });
      results[p.id] =
        outcome.status === "done"
          ? `${outcome.suggestions} sugerencias`
          : `${outcome.status}: ${outcome.reason}`;
      if (outcome.status === "failed")
        logger.error("Revisión semanal falló", { propertyId: p.id, outcome });
    }
    logger.info("Revisión semanal del vendedor", results);
    return results;
  },
});
