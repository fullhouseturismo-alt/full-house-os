// Cierre diario (3:00 del alojamiento): carga la noche en cada cuenta, marca los no-shows, deja para
// repaso las unidades ocupadas, recalcula los números del día y arma el reporte. Cada paso se puede
// repetir sin duplicar nada, así que un cierre cortado se vuelve a correr.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/domain/booking/stay";
import { track } from "@/domain/events/track";
import type { Database, Json } from "@/lib/supabase/database.types";
import { formatDate, localToUtc, toLocalDateString } from "@/lib/dates";
import { formatMoney, type Currency } from "@/lib/money";
import { errorText, fetchAllPages } from "@/lib/supabase/pages";
import { PAYMENT_METHODS, type PaymentMethod } from "./folio";
import { markNoShow } from "./inventory";
import { receptionSettings } from "./reception-settings";

type Db = SupabaseClient<Database>;

export type CloseReport = {
  currency: Currency;
  unitsAvailable: number;
  unitsSold: number;
  occupancy: number | null;
  adrCents: number | null;
  roomRevenueCents: number;
  arrivals: { done: number; expected: number };
  departures: { done: number; expected: number };
  inHouse: number;
  nightsPosted: number;
  noShows: string[];
  /** Cosas que necesitan que alguien las mire. */
  alerts: string[];
  payments: { method: string; cents: number }[];
  registrationsPurged: number;
};

export type CloseDeps = {
  removeFiles(paths: string[]): Promise<void>;
  sendReport(
    to: string[],
    subject: string,
    html: string,
    key: string,
  ): Promise<"sent" | "simulated" | "failed">;
};

export type CloseOutcome =
  | { status: "done"; report: CloseReport }
  | { status: "skipped" }
  | { status: "failed"; error: string };

export type CloseProperty = {
  id: string;
  org_id: string;
  name: string;
  currency: string;
  timezone: string;
  settings: unknown;
};

const day = (d: string) => formatDate(`${d}T12:00:00Z`);

/** El día que le toca cerrar a esta hora: ayer, recién desde las 3. */
export function dateToClose(now: Date, tz: string): string | null {
  const hour =
    Number(
      now.toLocaleString("en-GB", {
        hour: "2-digit",
        hour12: false,
        timeZone: tz,
      }),
    ) % 24;
  return hour >= 3 ? addDays(toLocalDateString(now, tz), -1) : null;
}

export async function runDailyClose(
  db: Db,
  property: CloseProperty,
  date: string,
  deps: CloseDeps,
  now = new Date(),
): Promise<CloseOutcome> {
  const { error: insertError } = await db
    .from("daily_closes")
    .insert({ org_id: property.org_id, property_id: property.id, date });
  if (insertError) {
    // Ya existe: se retoma solo si falló o si quedó cortado hace más de 30 minutos.
    const stale = new Date(Date.now() - 30 * 60_000).toISOString();
    const { data: retry } = await db
      .from("daily_closes")
      .update({ status: "running", error: null })
      .eq("property_id", property.id)
      .eq("date", date)
      .or(`status.eq.failed,and(status.eq.running,updated_at.lt.${stale})`)
      .select("id");
    if (!retry?.length) return { status: "skipped" };
  }
  try {
    const report = await closeDay(db, property, date, deps, now);
    const subject = `${property.name}: cierre del ${day(date)}`;
    const to = await recipients(db, property.org_id, property.id);
    const email = to.length
      ? await deps.sendReport(
          to,
          subject,
          reportHtml(subject, report),
          `daily-close/${property.id}/${date}`,
        )
      : "no_recipients";
    const { error } = await db
      .from("daily_closes")
      .update({
        status: "done",
        report: report as unknown as NonNullable<Json>,
        email_status: email,
        finished_at: new Date().toISOString(),
      })
      .eq("property_id", property.id)
      .eq("date", date);
    if (error) throw error;
    await track(db, {
      orgId: property.org_id,
      propertyId: property.id,
      name: "daily_close_done",
      dedupKey: `daily_close_done:${property.id}:${date}`,
      source: "system",
      properties: { date },
    });
    return { status: "done", report };
  } catch (err) {
    const error = errorText(err);
    await db
      .from("daily_closes")
      .update({ status: "failed", error })
      .eq("property_id", property.id)
      .eq("date", date);
    return { status: "failed", error };
  }
}

const STAY =
  "id, status, check_in, check_out, guests(display_name), reservation_units(unit_id, units(name))" as const;

async function closeDay(
  db: Db,
  property: CloseProperty,
  date: string,
  deps: CloseDeps,
  now: Date,
): Promise<CloseReport> {
  const settings = receptionSettings(property.settings);
  const { data: stays, error } = await fetchAllPages((a, b) =>
    db
      .from("reservations")
      .select(STAY)
      .eq("property_id", property.id)
      .in("status", ["confirmed", "checked_in", "checked_out"])
      .lte("check_in", date)
      .gte("check_out", date)
      .order("id")
      .range(a, b),
  );
  if (error) throw error;
  const { data: late, error: lateError } = await db
    .from("reservations")
    .select(STAY)
    .eq("property_id", property.id)
    .eq("status", "checked_in")
    .lt("check_out", date);
  if (lateError) throw lateError;
  const who = (r: (typeof stays)[number]) =>
    `${r.guests?.display_name ?? "Sin nombre"} (${r.reservation_units[0]?.units?.name ?? "sin unidad"})`;

  const alerts: string[] = [];
  let nightsPosted = 0;
  for (const r of [...stays, ...late].filter(
    (s) => s.status === "checked_in",
  )) {
    const { data: n, error: e } = await db.rpc("post_room_nights", {
      p_reservation_id: r.id,
      p_until: addDays(date, 1),
    });
    if (e) throw e;
    nightsPosted += n ?? 0;
    if (r.check_out <= date)
      alerts.push(
        `${who(r)} tenía salida el ${day(r.check_out)} y no se hizo el check-out.`,
      );
  }

  // Si nadie usa el check-in del sistema, "no llegó" no significa nada: se avisa y no se libera.
  const { count: recent, error: recentError } = await db
    .from("reservations")
    .select("id", { count: "exact", head: true })
    .eq("property_id", property.id)
    .gte(
      "checked_in_at",
      new Date(now.getTime() - 7 * 86_400_000).toISOString(),
    );
  if (recentError) throw recentError;
  const noShows: string[] = [];
  for (const r of stays.filter(
    (s) => s.status === "confirmed" && s.check_out > date,
  )) {
    if (r.check_in === date && settings.auto_no_show && (recent ?? 0) > 0) {
      const done = await markNoShow(db, r.id, { source: "system" });
      if (done.ok) noShows.push(who(r));
      else alerts.push(`No se pudo marcar que no vino ${who(r)}.`);
    } else {
      alerts.push(
        `${who(r)} tenía llegada el ${day(r.check_in)} y no se hizo el check-in. Si no vino, marcalo en la reserva.`,
      );
    }
  }

  const occupied = stays
    .filter((s) => s.status === "checked_in" && s.check_out > date)
    .flatMap((s) => s.reservation_units.map((u) => u.unit_id));
  if (occupied.length) {
    const { data: units, error: e } = await db
      .from("units")
      .select("id, housekeeping_status")
      .eq("property_id", property.id)
      .in("housekeeping_status", ["clean", "inspected"]);
    if (e) throw e;
    for (const u of units.filter((x) => occupied.includes(x.id)))
      await db.rpc("set_unit_housekeeping", {
        p_unit_id: u.id,
        p_status: "dirty",
        p_notes: "Cierre diario: unidad ocupada",
      });
  }

  const { error: kpiError } = await db.rpc("refresh_kpi_daily", {
    p_property_id: property.id,
    p_from: date,
    p_to: date,
  });
  if (kpiError) throw kpiError;
  const { data: kpi } = await db
    .from("kpi_daily")
    .select(
      "units_available, units_sold, occupancy, adr_cents, room_revenue_cents",
    )
    .eq("property_id", property.id)
    .eq("date", date)
    .maybeSingle();

  const from = localToUtc(date, "00:00", property.timezone).toISOString();
  const to = localToUtc(
    addDays(date, 1),
    "00:00",
    property.timezone,
  ).toISOString();
  const { data: payments, error: payError } = await fetchAllPages((a, b) =>
    db
      .from("payments")
      .select("id, provider, amount_cents")
      .eq("property_id", property.id)
      .eq("status", "approved")
      .eq("currency", property.currency)
      .gte("paid_at", from)
      .lt("paid_at", to)
      .order("id")
      .range(a, b),
  );
  if (payError) throw payError;
  const byMethod = new Map<string, number>();
  for (const p of payments)
    byMethod.set(
      p.provider,
      (byMethod.get(p.provider) ?? 0) + Number(p.amount_cents),
    );

  const registrationsPurged = await purgeRegistrations(
    db,
    property.id,
    toLocalDateString(now, property.timezone),
    deps,
  );
  const arrivals = stays.filter((s) => s.check_in === date);
  const departures = stays.filter(
    (s) => s.check_out === date && s.status !== "confirmed",
  );
  return {
    currency: property.currency === "USD" ? "USD" : "ARS",
    unitsAvailable: kpi?.units_available ?? 0,
    unitsSold: kpi?.units_sold ?? 0,
    occupancy: kpi?.occupancy == null ? null : Number(kpi.occupancy),
    adrCents: kpi?.adr_cents == null ? null : Number(kpi.adr_cents),
    roomRevenueCents: Number(kpi?.room_revenue_cents ?? 0),
    arrivals: {
      done: arrivals.filter((s) => s.status !== "confirmed").length,
      expected: arrivals.length,
    },
    departures: {
      done: departures.filter((s) => s.status === "checked_out").length,
      expected: departures.length,
    },
    inHouse: occupied.length,
    nightsPosted,
    noShows,
    alerts,
    payments: [...byMethod].map(([method, cents]) => ({
      method: PAYMENT_METHODS[method as PaymentMethod] ?? "Cobrado por la OTA",
      cents,
    })),
    registrationsPurged,
  };
}

/** Borra fichas vencidas. Primero los archivos: si eso falla, la ficha queda para el próximo cierre. */
export async function purgeRegistrations(
  db: Db,
  propertyId: string,
  today: string,
  deps: Pick<CloseDeps, "removeFiles">,
): Promise<number> {
  const { data, error } = await db
    .from("guest_registrations")
    .select("id, document_photo_path, signature_path")
    .eq("property_id", propertyId)
    .lt("retain_until", today)
    .order("id")
    .limit(500);
  if (error) throw error;
  if (!data.length) return 0;
  const files = data
    .flatMap((g) => [g.document_photo_path, g.signature_path])
    .filter((p): p is string => !!p);
  if (files.length) await deps.removeFiles(files);
  for (let i = 0; i < data.length; i += 100) {
    const ids = data.slice(i, i + 100).map((g) => g.id);
    const { error: e } = await db
      .from("guest_registrations")
      .delete()
      .in("id", ids);
    if (e) throw e;
  }
  return data.length;
}

async function recipients(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<string[]> {
  const { data: members } = await db
    .from("memberships")
    .select("user_id, property_id")
    .eq("org_id", orgId)
    .in("role", ["owner", "manager"]);
  const ids = (members ?? [])
    .filter((m) => !m.property_id || m.property_id === propertyId)
    .map((m) => m.user_id);
  if (!ids.length) return [];
  const { data } = await db.from("profiles").select("email").in("user_id", ids);
  return [
    ...new Set(
      (data ?? []).map((p) => p.email).filter((e): e is string => !!e),
    ),
  ].sort();
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function reportHtml(title: string, r: CloseReport): string {
  const row = (k: string, v: string) =>
    `<tr><td style="padding:6px 16px 6px 0;color:#6b6459">${k}</td><td style="padding:6px 0"><strong>${v}</strong></td></tr>`;
  const list = (t: string, items: string[]) =>
    items.length
      ? `<h2 style="font-size:16px;margin:20px 0 6px">${t}</h2><ul>${items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`
      : "";
  const rows = [
    row(
      "Ocupación",
      r.occupancy === null
        ? "Sin datos"
        : `${Math.round(r.occupancy * 100)}% (${r.unitsSold} de ${r.unitsAvailable})`,
    ),
    row(
      "Tarifa promedio",
      r.adrCents === null ? "Sin datos" : formatMoney(r.adrCents, r.currency),
    ),
    row("Alojamiento del día", formatMoney(r.roomRevenueCents, r.currency)),
    row("Llegadas", `${r.arrivals.done} de ${r.arrivals.expected}`),
    row("Salidas", `${r.departures.done} de ${r.departures.expected}`),
    row(
      "Cobrado",
      r.payments
        .map((p) => `${esc(p.method)}: ${formatMoney(p.cents, r.currency)}`)
        .join("<br>") || "Nada",
    ),
  ].join("");
  return `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;color:#221f1a;max-width:560px;margin:0 auto;padding:16px"><h1 style="font-size:20px">${esc(title)}</h1><table>${rows}</table>${list("No vinieron", r.noShows)}${list("Para revisar", r.alerts)}</body></html>`;
}
