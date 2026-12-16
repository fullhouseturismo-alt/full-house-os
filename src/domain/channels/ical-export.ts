// Calendario de exportación de una unidad, por token: lo que se vendió o se bloqueó acá, para que
// Airbnb, Booking y otras lo bloqueen de su lado. Sin datos personales (solo fechas). Si el token
// es de un calendario de importación, se dejan afuera los bloqueos que vinieron de ese mismo
// calendario (para no devolverle a la plataforma sus propias reservas).
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, format, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { ExportEvent } from "@/integrations/ical/generator";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

/** Tokens válidos: hexadecimal largo (el que genera la base o rotateExportToken). */
export function isExportToken(token: string): boolean {
  return /^[a-f0-9]{32,128}$/.test(token);
}

export const EXPORT_WINDOW = { pastDays: 30, futureDays: 730 };

export type IcalExport = {
  feedId: string;
  unitId: string;
  events: ExportEvent[];
};

const ACTIVE = ["tentative", "confirmed", "checked_in"] as const;

/** Arma los eventos de exportación de la unidad del token, o null si el token no sirve. */
export async function loadIcalExport(
  raw: Db,
  token: string,
  now: Date = new Date(),
): Promise<IcalExport | null> {
  const db = strictReads(raw);
  if (!isExportToken(token)) return null;
  const { data: feed } = await db
    .from("ical_feeds")
    .select("id, unit_id, unit_type_id, properties(timezone)")
    .eq("export_token", token)
    .maybeSingle();
  if (!feed || !feed.unit_id) return null;
  const unitId = feed.unit_id;

  const tz = feed.properties?.timezone ?? "America/Argentina/Buenos_Aires";
  const today = formatInTimeZone(now, tz, "yyyy-MM-dd");
  const from = format(
    addDays(parseISO(today), -EXPORT_WINDOW.pastDays),
    "yyyy-MM-dd",
  );
  const to = format(
    addDays(parseISO(today), EXPORT_WINDOW.futureDays),
    "yyyy-MM-dd",
  );

  const { count: unitsOfType } = await db
    .from("units")
    .select("id", { count: "exact", head: true })
    .eq("unit_type_id", feed.unit_type_id)
    .eq("active", true);
  // Si el tipo tiene una sola unidad, lo que ocupa al tipo (reservas sin unidad, bloqueos del
  // tipo) también ocupa esta unidad.
  const singleUnit = unitsOfType === 1;

  const [assigned, unassigned, blocks] = await Promise.all([
    fetchAllPages((a, b) =>
      db
        .from("reservation_units")
        .select(
          "reservation_id, reservations!inner(check_in, check_out, status)",
        )
        .eq("unit_id", unitId)
        .eq("active", true)
        .overlaps("stay", `[${from},${to})`)
        .order("id")
        .range(a, b),
    ),
    singleUnit
      ? fetchAllPages((a, b) =>
          db
            .from("reservations")
            .select("id, check_in, check_out, reservation_units(id)")
            .eq("unit_type_id", feed.unit_type_id)
            .in("status", [...ACTIVE])
            .lt("check_in", to)
            .gt("check_out", from)
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({
          data: [] as {
            id: string;
            check_in: string;
            check_out: string;
            reservation_units: { id: string }[];
          }[],
        }),
    fetchAllPages((a, b) =>
      db
        .from("inventory_blocks")
        .select("id, unit_id, starts_on, ends_on, feed_id")
        .eq("unit_type_id", feed.unit_type_id)
        // Las plataformas leen este calendario cada varias horas: una fecha guardada 15 minutos para
        // pagar quedaría cerrada mucho más que eso.
        .neq("source", "web_hold")
        .or(
          singleUnit
            ? `unit_id.eq.${feed.unit_id},unit_id.is.null`
            : `unit_id.eq.${feed.unit_id}`,
        )
        .lt("starts_on", to)
        .gt("ends_on", from)
        .order("id")
        .range(a, b),
    ),
  ]);

  const events: ExportEvent[] = [];
  for (const r of assigned.data ?? []) {
    const res = r.reservations;
    if (!res || !(ACTIVE as readonly string[]).includes(res.status)) continue;
    events.push({
      id: r.reservation_id,
      kind: "reservation",
      startsOn: res.check_in,
      endsOn: res.check_out,
    });
  }
  for (const r of unassigned.data ?? []) {
    if (r.reservation_units.length > 0) continue;
    events.push({
      id: r.id,
      kind: "reservation",
      startsOn: r.check_in,
      endsOn: r.check_out,
    });
  }
  for (const b of blocks.data ?? []) {
    if (b.feed_id === feed.id) continue;
    events.push({
      id: b.id,
      kind: "block",
      startsOn: b.starts_on,
      endsOn: b.ends_on,
    });
  }
  return { feedId: feed.id, unitId: feed.unit_id, events };
}
