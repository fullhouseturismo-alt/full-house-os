// Puesta al día de la pauta: baja los números y después calcula de qué anuncio vino cada consulta.
// Lo usan la tarea de las 5.30 y el botón "Actualizar ahora" de la pantalla Pauta.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeAttribution,
  type AttributionTotals,
} from "@/domain/attribution/compute";
import type { Database } from "@/lib/supabase/database.types";
import { errorText, fetchAllPages } from "@/lib/supabase/pages";
import { strictReads } from "@/lib/supabase/strict-reads";
import { ingestAds, type IngestResult } from "./ads-ingest";
import type { FetchLike } from "./conversion-http";

type Db = SupabaseClient<Database>;

/** Con límite de consultas o caída de la plataforma se reintenta solo: no es para avisar. */
export function reportIngest(results: readonly IngestResult[]) {
  for (const r of results)
    if (r.status === "failed" && !r.retryable)
      Sentry.captureMessage("ingest-ads: una cuenta no se pudo bajar", {
        level: "error",
        tags: { area: "pauta", plataforma: r.platform },
        extra: { accountId: r.accountId, error: r.error },
        fingerprint: ["ingest-ads", r.accountId],
      });
}

export async function refreshAds(
  db: Db,
  opts: { propertyId?: string; fetch?: FetchLike; now?: Date } = {},
): Promise<{ accounts: IngestResult[]; attribution: AttributionTotals }> {
  const accounts = await ingestAds(db, opts);
  reportIngest(accounts);
  const { data: properties, error } = await fetchAllPages((a, b) => {
    const q = strictReads(db)
      .from("properties")
      .select("id, org_id")
      .order("id")
      .range(a, b);
    return opts.propertyId ? q.eq("id", opts.propertyId) : q;
  });
  if (error) throw new Error(`pauta: ${errorText(error)}`);
  const attribution = { looked: 0, created: 0, updated: 0 };
  for (const p of properties)
    try {
      const t = await computeAttribution(db, {
        orgId: p.org_id,
        propertyId: p.id,
        now: opts.now,
      });
      attribution.looked += t.looked;
      attribution.created += t.created;
      attribution.updated += t.updated;
    } catch (err) {
      // Con un solo alojamiento lo pidió una persona: tiene que enterarse.
      if (opts.propertyId) throw err;
      Sentry.captureException(err, {
        tags: { area: "pauta", tarea: "compute-attribution" },
      });
    }
  return { accounts, attribution };
}
