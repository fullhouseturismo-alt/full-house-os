// Une el cierre diario con el email y el depósito de documentos. Lo usan la tarea de las 3:00 y el
// botón "Hacer el cierre" del panel.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  dateToClose,
  purgeRegistrations,
  runDailyClose,
  type CloseDeps,
  type CloseOutcome,
} from "@/domain/pms/daily-close";
import { receptionSettings } from "@/domain/pms/reception-settings";
import { removeGuestFiles, sweepGuestFiles } from "@/lib/guest-files";
import { toLocalDateString } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createServiceClient } from "@/lib/supabase/service";
import { sendEmail } from "./resend";

type Db = SupabaseClient<Database>;
const FIELDS =
  "id, org_id, name, currency, timezone, settings, is_demo" as const;

function deps(db: Db, isDemo: boolean): CloseDeps {
  return {
    removeFiles: (paths) => removeGuestFiles(db, paths),
    async sendReport(to, subject, html, key) {
      // Los datos de demostración no mandan emails de verdad.
      if (isDemo) return "simulated";
      return (await sendEmail({ to, subject, html, idempotencyKey: key }))
        .status;
    },
  };
}

export async function closeProperty(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<{ outcome: CloseOutcome; date: string | null }> {
  const { data: p } = await db
    .from("properties")
    .select(FIELDS)
    .eq("id", propertyId)
    .single();
  if (!p)
    return {
      outcome: { status: "failed", error: "Alojamiento inexistente" },
      date: null,
    };
  const date = dateToClose(now, p.timezone);
  if (!date) return { outcome: { status: "skipped" }, date: null };
  return {
    outcome: await runDailyClose(db, p, date, deps(db, p.is_demo), now),
    date,
  };
}

/** Borra fichas vencidas y archivos sueltos de todos los alojamientos, cierren el día o no. */
export async function runRetention(now = new Date()) {
  const db = createServiceClient();
  const { data: properties, error } = await fetchAllPages((a, b) =>
    db.from("properties").select(FIELDS).order("id").range(a, b),
  );
  if (error) throw error;
  let purged = 0;
  const failed: string[] = [];
  for (const p of properties)
    try {
      purged += await purgeRegistrations(
        db,
        p.id,
        toLocalDateString(now, p.timezone),
        deps(db, p.is_demo),
      );
    } catch (err) {
      console.error(
        "[retencion]",
        p.id,
        err instanceof Error ? err.message : err,
      );
      failed.push(p.id);
    }
  return { purged, files: await sweepGuestFiles(db), failed };
}

export async function runPendingCloses(now = new Date()) {
  const db = createServiceClient();
  const { data: properties, error } = await fetchAllPages((a, b) =>
    db.from("properties").select(FIELDS).order("id").range(a, b),
  );
  if (error) throw error;
  const out: (CloseOutcome & { propertyId: string; date: string })[] = [];
  for (const p of properties) {
    const date = dateToClose(now, p.timezone);
    if (!date || !receptionSettings(p.settings).daily_close) continue;
    const { data: row } = await db
      .from("daily_closes")
      .select("status")
      .eq("property_id", p.id)
      .eq("date", date)
      .maybeSingle();
    if (row?.status === "done") continue;
    out.push({
      ...(await runDailyClose(db, p, date, deps(db, p.is_demo), now)),
      propertyId: p.id,
      date,
    });
  }
  return out;
}
