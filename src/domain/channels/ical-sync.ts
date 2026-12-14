// Respaldo iCal: lee los calendarios de importación de cada unidad (Airbnb, Booking, otro PMS) y
// los convierte en bloqueos "ical". Si un calendario no baja o no es iCal, no se toca nada de lo
// guardado: se anota el error y se sigue con el próximo. La descarga se inyecta (el dominio no
// llama APIs) y la conversión de texto a noches es pura (parseIcal).
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatInTimeZone } from "date-fns-tz";
import { parseIcal } from "@/integrations/ical/parser";
import {
  ICAL_ERROR_TEXT,
  type IcalEvent,
  type IcalFetchResult,
} from "@/integrations/ical/types";
import type { Database } from "@/lib/supabase/database.types";
import {
  applyExternalBlocks,
  type IncomingBlock,
  type OverbookingNotices,
  type SyncSummary,
} from "./external-blocks";

type Db = SupabaseClient<Database>;

export type IcalSyncDeps = {
  fetchCalendar: (url: string) => Promise<IcalFetchResult>;
  notices: OverbookingNotices;
  now?: Date;
};

export type FeedSyncResult =
  | ({ ok: true; feedId: string; skipped: number } & SyncSummary)
  | { ok: false; feedId: string; error: string };

/** Nombre corto del origen para los textos ("airbnb.com"). */
export function feedHost(url: string | null): string {
  try {
    return url
      ? new URL(url).hostname.replace(/^www\./, "")
      : "calendario externo";
  } catch {
    return "calendario externo";
  }
}

/** Eventos del calendario a bloqueos del tipo y la unidad del feed. Puro. */
export function eventsToBlocks(
  events: IcalEvent[],
  feed: { unit_type_id: string; unit_id: string | null },
): IncomingBlock[] {
  return events.map((e) => ({
    uid: e.uid,
    unitTypeId: feed.unit_type_id,
    unitId: feed.unit_id,
    startsOn: e.startsOn,
    endsOn: e.endsOn,
  }));
}

type FeedRow = {
  id: string;
  org_id: string;
  property_id: string;
  unit_id: string | null;
  unit_type_id: string;
  url: string | null;
  properties: { timezone: string; source_of_truth: string } | null;
};

async function markFeed(
  db: Db,
  feedId: string,
  patch: { last_synced_at?: string; last_error: string | null },
) {
  await db.from("ical_feeds").update(patch).eq("id", feedId);
}

async function syncOne(
  db: Db,
  feed: FeedRow,
  deps: IcalSyncDeps,
): Promise<FeedSyncResult> {
  const now = deps.now ?? new Date();
  const tz = feed.properties?.timezone ?? "America/Argentina/Buenos_Aires";
  const today = formatInTimeZone(now, tz, "yyyy-MM-dd");
  if (!feed.url)
    return {
      ok: false,
      feedId: feed.id,
      error: "El calendario no tiene dirección.",
    };

  const fetched = await deps.fetchCalendar(feed.url);
  if (!fetched.ok) {
    const error = `${ICAL_ERROR_TEXT[fetched.reason] ?? "No se pudo bajar el calendario."}${fetched.detail ? ` (${fetched.detail})` : ""}`;
    await markFeed(db, feed.id, { last_error: error.slice(0, 300) });
    return { ok: false, feedId: feed.id, error };
  }
  const parsed = parseIcal(fetched.text, { timeZone: tz, today });
  if (!parsed.ok) {
    const error =
      ICAL_ERROR_TEXT[parsed.reason] ?? "El calendario no se pudo leer.";
    await markFeed(db, feed.id, { last_error: error });
    return { ok: false, feedId: feed.id, error };
  }
  const host = feedHost(feed.url);
  try {
    const summary = await applyExternalBlocks(
      db,
      {
        orgId: feed.org_id,
        propertyId: feed.property_id,
        source: "ical",
        feedId: feed.id,
        originLabel: `El calendario de ${host}`,
        reason: `Calendario externo (${host})`,
        today,
      },
      eventsToBlocks(parsed.events, feed),
      deps.notices,
    );
    await markFeed(db, feed.id, {
      last_synced_at: now.toISOString(),
      last_error: null,
    });
    const skipped = Object.values(parsed.skipped).reduce(
      (a, b) => a + (b ?? 0),
      0,
    );
    return { ok: true, feedId: feed.id, skipped, ...summary };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Error desconocido";
    await markFeed(db, feed.id, { last_error: error.slice(0, 300) });
    return { ok: false, feedId: feed.id, error };
  }
}

const FEED_SELECT =
  "id, org_id, property_id, unit_id, unit_type_id, url, properties(timezone, source_of_truth)";

/** Guarda el estado de la conexión iCal del alojamiento (para la pantalla de salud). */
async function markConnection(db: Db, orgId: string, propertyId: string, now: Date) {
  // El estado sale de todos los calendarios del alojamiento, no solo de los de esta corrida.
  const { data: feeds } = await db
    .from("ical_feeds")
    .select("last_error")
    .eq("property_id", propertyId)
    .eq("direction", "import");
  const all = feeds ?? [];
  const failed = all.filter((f) => f.last_error);
  await db.from("channel_connections").upsert(
    {
      org_id: orgId,
      property_id: propertyId,
      provider: "ical",
      status: failed.length === 0 ? "active" : "error",
      last_pull_at: now.toISOString(),
      last_error: failed.length
        ? `${failed.length} de ${all.length} calendarios con error: ${failed[0]!.last_error}`.slice(0, 300)
        : null,
    },
    { onConflict: "property_id,provider" },
  );
}

/**
 * Sincroniza los calendarios de importación. Sin filtro: todos los alojamientos que no estén en
 * Channex (ahí las OTAs entran por Channex y un iCal viejo daría choques falsos).
 */
export async function syncIcalFeeds(
  db: Db,
  deps: IcalSyncDeps,
  filter: { propertyId?: string; feedId?: string } = {},
): Promise<FeedSyncResult[]> {
  let q = db
    .from("ical_feeds")
    .select(FEED_SELECT)
    .eq("direction", "import")
    .not("url", "is", null);
  if (filter.propertyId) q = q.eq("property_id", filter.propertyId);
  if (filter.feedId) q = q.eq("id", filter.feedId);
  const { data, error } = await q.order("property_id");
  if (error)
    throw new Error(`No se pudieron leer los calendarios: ${error.message}`);
  const feeds = (data ?? []) as FeedRow[];
  const results: FeedSyncResult[] = [];
  const byProperty = new Map<
    string,
    { orgId: string; results: FeedSyncResult[] }
  >();
  for (const feed of feeds) {
    if (!filter.feedId && feed.properties?.source_of_truth === "channex")
      continue;
    const r = await syncOne(db, feed, deps);
    results.push(r);
    const entry = byProperty.get(feed.property_id) ?? {
      orgId: feed.org_id,
      results: [],
    };
    entry.results.push(r);
    byProperty.set(feed.property_id, entry);
  }
  const now = deps.now ?? new Date();
  for (const [propertyId, e] of byProperty)
    await markConnection(db, e.orgId, propertyId, now);
  return results;
}
