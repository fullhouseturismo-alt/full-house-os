// Fechas flojas (día 14): una vez por día, a las 7 de la mañana del hotel, mira la ocupación desde
// dentro de una semana hasta el horizonte del hotel (30 días por defecto), con objetivo separado para
// fin de semana y días de semana, y, para los tramos por debajo, deja una campaña de email en
// borrador con su segmento y una propuesta para aprobar con un toque. Nunca baja el precio. También
// arma la campaña de reactivación de temporada baja. El envío, cuando la aprueban, pasa por el motor
// de contacto como cualquier campaña (con la fuente gap_fill o reactivation).
import type { SupabaseClient } from "@supabase/supabase-js";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import {
  DEFAULT_GAP_HORIZON_DAYS,
  findGaps,
  GAP_LEAD_DAYS,
  leverFor,
  proposalFor,
  reactivationFor,
  seasonOf,
  type DayOccupancy,
  type Proposal,
} from "@/domain/contact/gaps";
import { formatInTimeZone } from "date-fns-tz";
import { addDays } from "@/domain/booking/stay";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const DEFAULT_OCCUPANCY_TARGET = 0.7;

/** Ocupación por día de los próximos `days` días (desde hoy en la hora del hotel). */
export async function occupancyAhead(
  db: Db,
  propertyId: string,
  today: string,
  days = 57,
): Promise<DayOccupancy[]> {
  const { data, error } = await db.rpc("occupancy_by_day", {
    p_property_id: propertyId,
    p_from: today,
    p_to: addDays(today, days - 1),
  });
  if (error) throw new Error(`ocupación: ${error.message}`);
  return (data ?? []).map((d) => ({
    day: d.day,
    units: Number(d.units),
    sold: Number(d.sold),
  }));
}

async function segmentFor(
  db: Db,
  base: { org_id: string; property_id: string },
  p: Proposal,
): Promise<string> {
  const { data: found } = await db
    .from("segments")
    .select("id")
    .eq("property_id", base.property_id)
    .eq("name", p.segmentName)
    .maybeSingle();
  if (found) return found.id;
  const { data, error } = await db
    .from("segments")
    .insert({
      ...base,
      name: p.segmentName,
      definition: { reglas: p.rules } as NonNullable<Json>,
    })
    .select("id")
    .single();
  if (error) throw new Error(`segmento: ${error.message}`);
  return data.id;
}

async function draftCampaign(
  db: Db,
  base: { org_id: string; property_id: string },
  p: Proposal,
  source: "gap_fill" | "reactivation",
  isDemo: boolean,
): Promise<{ campaignId: string; segmentId: string }> {
  const segmentId = await segmentFor(db, base, p);
  const { data, error } = await db
    .from("email_campaigns")
    .insert({
      ...base,
      name: p.name,
      subject: p.subject,
      preview_text: p.previewText,
      topic: "offers",
      segment_id: segmentId,
      content: { blocks: p.blocks } as NonNullable<Json>,
      status: "draft",
      source,
      is_demo: isDemo,
    })
    .select("id")
    .single();
  if (error) throw new Error(`campaña: ${error.message}`);
  return { campaignId: data.id, segmentId };
}

export type GapScan = { proposals: number; gaps: number; skipped?: string };

/** Busca fechas flojas en un alojamiento y deja las propuestas nuevas (idempotente por tramo). */
export async function scanGaps(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<GapScan> {
  const [{ data: p }, { data: policy }] = await Promise.all([
    db
      .from("properties")
      .select("id, org_id, name, timezone, settings, is_demo")
      .eq("id", propertyId)
      .single(),
    db
      .from("contact_policies")
      .select("occupancy_target, weekend_occupancy_target, gap_horizon_days")
      .eq("property_id", propertyId)
      .maybeSingle(),
  ]);
  if (!p) return { proposals: 0, gaps: 0, skipped: "no_property" };
  const targets = {
    weekday: Number(policy?.occupancy_target ?? DEFAULT_OCCUPANCY_TARGET),
    weekend: Number(
      policy?.weekend_occupancy_target ?? DEFAULT_OCCUPANCY_TARGET,
    ),
  };
  const horizon = policy?.gap_horizon_days ?? DEFAULT_GAP_HORIZON_DAYS;
  const today = formatInTimeZone(now, p.timezone, "yyyy-MM-dd");
  const days = await occupancyAhead(db, propertyId, today, horizon);
  const units = Math.max(0, ...days.map((d) => d.units));
  if (!units) return { proposals: 0, gaps: 0, skipped: "no_units" };
  // Vencen las propuestas que ya quedaron a menos de una semana o fuera del horizonte.
  await db
    .from("gap_fill_proposals")
    .update({ status: "expired" })
    .eq("property_id", propertyId)
    .eq("status", "proposed")
    .or(
      `date_from.lt.${addDays(today, GAP_LEAD_DAYS)},date_from.gte.${addDays(today, horizon)}`,
    );

  const gaps = findGaps(days, targets, { horizonDays: horizon });
  const benefit = bookingEngineSettings(p.settings).benefit || null;
  const base = { org_id: p.org_id, property_id: p.id };
  let proposals = 0;
  for (const gap of gaps) {
    // Los tramos se cuentan desde hoy y se corren un día por día: si ya hay una propuesta (abierta,
    // aprobada o descartada) que toca esas fechas, no se arma otra.
    const { data: overlap } = await db
      .from("gap_fill_proposals")
      .select("id")
      .eq("property_id", p.id)
      .in("status", ["proposed", "approved", "dismissed"])
      .lte("date_from", gap.to)
      .gte("date_to", gap.from)
      .limit(1);
    if (overlap?.length) continue;
    const lever = leverFor(gap, { benefit, units });
    const proposal = proposalFor(gap, lever, { name: p.name, benefit });
    const { campaignId, segmentId } = await draftCampaign(
      db,
      base,
      proposal,
      "gap_fill",
      p.is_demo,
    );
    const { error } = await db.from("gap_fill_proposals").insert({
      ...base,
      date_from: gap.from,
      date_to: gap.to,
      occupancy: gap.occupancy,
      weekday_occupancy: gap.weekdayOccupancy,
      weekend_occupancy: gap.weekendOccupancy,
      target: targets.weekday,
      weekend_target: targets.weekend,
      free_nights: gap.freeNights,
      season: seasonOf(gap.from),
      lever,
      segment_id: segmentId,
      campaign_id: campaignId,
      is_demo: p.is_demo,
    });
    if (error) {
      // Otra vuelta la creó al mismo tiempo: se descarta el borrador repetido.
      await db.from("email_campaigns").delete().eq("id", campaignId);
      if (error.code !== "23505")
        throw new Error(`fechas flojas: ${error.message}`);
      continue;
    }
    proposals++;
  }
  return { proposals, gaps: gaps.length };
}

/** Borrador de reactivación: huéspedes que no vienen hace más de N meses y no tienen reserva. */
export async function draftReactivation(
  db: Db,
  propertyId: string,
  months: number,
): Promise<{ campaignId: string }> {
  const { data: p, error } = await db
    .from("properties")
    .select("id, org_id, name, settings, is_demo")
    .eq("id", propertyId)
    .single();
  if (error || !p) throw new Error("alojamiento no encontrado");
  const benefit = bookingEngineSettings(p.settings).benefit || null;
  const { campaignId } = await draftCampaign(
    db,
    { org_id: p.org_id, property_id: p.id },
    reactivationFor(months, { name: p.name, benefit }),
    "reactivation",
    p.is_demo,
  );
  return { campaignId };
}

/** La vuelta horaria: corre en cada alojamiento al que le toca su hora 7 de la mañana. */
export async function runDailyGapScan(
  db: Db,
  now = new Date(),
): Promise<Record<string, GapScan>> {
  const { data: properties } = await db
    .from("properties")
    .select("id, timezone");
  const out: Record<string, GapScan> = {};
  for (const p of properties ?? []) {
    if (formatInTimeZone(now, p.timezone, "H") !== "7") continue;
    try {
      out[p.id] = await scanGaps(db, p.id, now);
    } catch (err) {
      console.error(
        "fechas flojas falló",
        p.id,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return out;
}
