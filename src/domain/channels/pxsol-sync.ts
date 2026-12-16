// Lectura de Pxsol para hoteles en transición (plan B, hoy en modo simulado): las reservas que
// Pxsol tiene en los próximos 365 días se vuelven bloqueos "pxsol" del tipo de unidad mapeado,
// con el mismo camino que iCal (alta, cambio, baja y alerta si choca con una venta propia).
// El lector se inyecta (el dominio no llama APIs).
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { PxsolReader, PxsolReservation } from "@/integrations/pxsol/types";
import type { Database } from "@/lib/supabase/database.types";
import {
  applyExternalBlocks,
  type IncomingBlock,
  type OverbookingNotices,
  type SyncSummary,
} from "./external-blocks";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export const PXSOL_WINDOW_DAYS = 365;

const BLOCKING: PxsolReservation["status"][] = [
  "confirmed",
  "pending",
  "checked_in",
];

/** Reservas de Pxsol a bloqueos por tipo de unidad. Puro. Devuelve también los tipos sin mapear. */
export function reservationsToBlocks(
  reservations: PxsolReservation[],
  typeMap: Map<string, string>,
): { blocks: IncomingBlock[]; unmapped: string[] } {
  const blocks: IncomingBlock[] = [];
  const unmapped = new Set<string>();
  for (const r of reservations) {
    if (!BLOCKING.includes(r.status)) continue;
    const unitTypeId = typeMap.get(r.roomTypeId);
    if (!unitTypeId) {
      unmapped.add(r.roomTypeId);
      continue;
    }
    for (let n = 0; n < r.rooms; n++)
      blocks.push({
        uid: r.rooms > 1 ? `${r.id}#${n + 1}` : r.id,
        unitTypeId,
        unitId: null,
        startsOn: r.checkIn,
        endsOn: r.checkOut,
      });
  }
  return { blocks, unmapped: [...unmapped] };
}

export type PxsolSyncDeps = {
  /** Lector para el alojamiento; roomTypeIds son los ids de Pxsol mapeados. */
  readerFor: (
    propertyId: string,
    roomTypeIds: string[],
  ) => Promise<PxsolReader>;
  notices: OverbookingNotices;
  now?: Date;
};

export type PxsolSyncResult =
  | ({
      ok: true;
      propertyId: string;
      mode: "mock" | "live";
      unmapped: string[];
    } & SyncSummary)
  | { ok: false; propertyId: string; error: string };

type Connection = {
  id: string;
  org_id: string;
  property_id: string;
  properties: { timezone: string; source_of_truth: string } | null;
};

async function syncProperty(
  raw: Db,
  c: Connection,
  deps: PxsolSyncDeps,
): Promise<PxsolSyncResult> {
  const db = strictReads(raw);
  const now = deps.now ?? new Date();
  const tz = c.properties?.timezone ?? "America/Argentina/Buenos_Aires";
  const today = formatInTimeZone(now, tz, "yyyy-MM-dd");
  const to = format(addDays(parseISO(today), PXSOL_WINDOW_DAYS), "yyyy-MM-dd");
  try {
    const { data: maps } = await db
      .from("channel_mappings")
      .select("local_id, external_id")
      .eq("connection_id", c.id)
      .eq("local_kind", "unit_type");
    const typeMap = new Map<string, string>(
      (maps ?? []).map((m) => [m.external_id, m.local_id]),
    );
    let reader = await deps.readerFor(c.property_id, [...typeMap.keys()]);
    // Simulado sin mapeo: se usan los tipos propios como si fueran los de Pxsol, para poder probar.
    if (reader.kind === "mock" && typeMap.size === 0) {
      const { data: types } = await db
        .from("unit_types")
        .select("id")
        .eq("property_id", c.property_id);
      for (const t of types ?? []) typeMap.set(t.id, t.id);
      reader = await deps.readerFor(c.property_id, [...typeMap.keys()]);
    }
    const reservations = await reader.listReservations({ from: today, to });
    const { blocks, unmapped } = reservationsToBlocks(reservations, typeMap);
    const summary = await applyExternalBlocks(
      db,
      {
        orgId: c.org_id,
        propertyId: c.property_id,
        source: "pxsol",
        feedId: null,
        originLabel: "Pxsol",
        reason:
          reader.kind === "mock"
            ? "Reserva en Pxsol (simulada)"
            : "Reserva en Pxsol",
        today,
      },
      blocks,
      deps.notices,
    );
    await db
      .from("channel_connections")
      .update({
        last_pull_at: now.toISOString(),
        status: "active",
        last_error: unmapped.length
          ? `Tipos de habitación de Pxsol sin mapear: ${unmapped.slice(0, 5).join(", ")}`.slice(
              0,
              300,
            )
          : null,
      })
      .eq("id", c.id);
    return {
      ok: true,
      propertyId: c.property_id,
      mode: reader.kind,
      unmapped,
      ...summary,
    };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Error desconocido";
    await db
      .from("channel_connections")
      .update({ status: "error", last_error: error.slice(0, 300) })
      .eq("id", c.id);
    return { ok: false, propertyId: c.property_id, error };
  }
}

/** Lee Pxsol para los alojamientos cuya fuente de verdad es Pxsol y tienen la conexión creada. */
export async function syncPxsol(
  db: Db,
  deps: PxsolSyncDeps,
  filter: { propertyId?: string } = {},
): Promise<PxsolSyncResult[]> {
  let q = db
    .from("channel_connections")
    .select(
      "id, org_id, property_id, properties!inner(timezone, source_of_truth)",
    )
    .eq("provider", "pxsol")
    .neq("status", "disconnected")
    .eq("properties.source_of_truth", "pxsol");
  if (filter.propertyId) q = q.eq("property_id", filter.propertyId);
  const { data, error } = await q;
  if (error)
    throw new Error(
      `No se pudieron leer las conexiones de Pxsol: ${error.message}`,
    );
  const results: PxsolSyncResult[] = [];
  for (const c of (data ?? []) as Connection[])
    results.push(await syncProperty(db, c, deps));
  return results;
}
