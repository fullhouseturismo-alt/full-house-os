// Cada 15 minutos lee por tema lo nuevo que dijeron los huéspedes: encuestas, mensajes, reseñas y notas.
import { logger, schedules } from "@trigger.dev/sdk";
import { readFeedback } from "@/ai/feedback/read";
import { createServiceClient } from "@/lib/supabase/service";

export const readFeedbackTask = schedules.task({
  id: "read-feedback",
  cron: "*/15 * * * *",
  maxDuration: 600,
  run: async () => {
    const db = createServiceClient();
    const { data, error } = await db.from("properties").select("id, org_id");
    if (error) throw new Error(`lectura por tema: ${error.message}`);
    let read = 0;
    for (const p of data) {
      try {
        const r = await readFeedback(db, { id: p.id, orgId: p.org_id });
        read += r.read;
        if (r.failed || r.budget)
          logger.warn("Lectura por tema", { p: p.id, ...r });
      } catch (err) {
        // Un hotel con problemas no frena a los demás.
        logger.error("Lectura por tema", { p: p.id, error: String(err) });
      }
    }
    return { read };
  },
});
