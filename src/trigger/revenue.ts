// Tareas de números: "refresh-kpis" (6:00) recalcula los indicadores guardados y las sugerencias de
// tarifa, "check-alerts" (cada hora) avisa lo importante una sola vez, "weekly-report" (lunes 8:30) arma
// y manda el informe y "generate-personas" (día 1, 5:00) rehace los tipos de huésped. Hora de Argentina.
import { logger, schedules } from "@trigger.dev/sdk";
import { generatePersonas } from "@/ai/personas/generate";
import { addDays } from "@/domain/booking/stay";
import { refreshSuggestions } from "@/domain/revenue/suggestions";
import { notifyAlerts } from "@/integrations/alerts";
import { generateWeeklyReport } from "@/integrations/weekly-report";
import { toLocalDateString } from "@/lib/dates";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createServiceClient } from "@/lib/supabase/service";

const timezone = "America/Argentina/Buenos_Aires";

type Db = ReturnType<typeof createServiceClient>;
type Property = { id: string; timezone: string };

/** Corre en todos los alojamientos; si uno falla, sigue con el resto y al final lo informa. */
async function forEachProperty(
  name: string,
  run: (db: Db, p: Property) => Promise<unknown>,
) {
  const db = createServiceClient();
  const { data, error } = await fetchAllPages((a, b) =>
    db
      .from("properties")
      .select("id, timezone")
      .order("created_at")
      .order("id")
      .range(a, b),
  );
  if (error) throw error;
  let failed = 0;
  for (const p of data) {
    try {
      logger.info(name, { propertyId: p.id, result: await run(db, p) });
    } catch (err) {
      failed++;
      logger.error(`${name} falló`, {
        propertyId: p.id,
        error: err instanceof Error ? err.message : "error",
      });
    }
  }
  if (failed)
    throw new Error(
      `${name}: falló en ${failed} de ${data.length} alojamientos`,
    );
  return { properties: data.length };
}

export const refreshKpisTask = schedules.task({
  id: "refresh-kpis",
  cron: { pattern: "0 6 * * *", timezone },
  maxDuration: 900,
  run: (payload) =>
    forEachProperty("Indicadores del día", async (db, p) => {
      const today = toLocalDateString(payload.timestamp, p.timezone);
      // Los últimos 60 días por cambios hechos tarde y los próximos 90 por reservas nuevas.
      const { error } = await db.rpc("refresh_kpi_daily", {
        p_property_id: p.id,
        p_from: addDays(today, -60),
        p_to: addDays(today, 90),
      });
      if (error) throw new Error(error.message);
      return refreshSuggestions(db, p.id, payload.timestamp);
    }),
});

export const checkAlertsTask = schedules.task({
  id: "check-alerts",
  cron: { pattern: "5 * * * *", timezone },
  maxDuration: 600,
  run: (payload) =>
    forEachProperty("Avisos", (db, p) =>
      notifyAlerts(db, p.id, payload.timestamp),
    ),
});

export const weeklyReportTask = schedules.task({
  id: "weekly-report",
  cron: { pattern: "30 8 * * 1", timezone },
  maxDuration: 1800,
  run: (payload) =>
    forEachProperty("Informe semanal", (db, p) =>
      generateWeeklyReport(db, p.id, { now: payload.timestamp }),
    ),
});

export const generatePersonasTask = schedules.task({
  id: "generate-personas",
  cron: { pattern: "0 5 1 * *", timezone },
  maxDuration: 1800,
  run: (payload) =>
    forEachProperty("Tipos de huésped", (db, p) =>
      generatePersonas(db, p.id, { now: payload.timestamp }),
    ),
});
