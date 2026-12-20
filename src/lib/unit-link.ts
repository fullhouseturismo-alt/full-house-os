// QR de la unidad (/u/<código>): encuentra la estadía en curso y la abre recién cuando la persona dice
// el apellido de la reserva. El celular queda habilitado con una cookie hasta la salida.
import "server-only";
import { createHash } from "node:crypto";
import { ATTEMPTS, surnameMatches } from "@/domain/concierge/access";
import { addDays } from "@/domain/booking/stay";
import { receptionSettings } from "@/domain/pms/reception-settings";
import { localToUtc, toLocalDateString } from "@/lib/dates";
import { createServiceClient } from "@/lib/supabase/service";

export const unitCookie = (code: string) => `fh_u_${code}`;

export async function unitByCode(code: string) {
  if (!/^[a-z0-9-]{6,40}$/.test(code)) return null;
  const db = createServiceClient();
  const { data: unit, error } = await db
    .from("units")
    .select(
      "id, name, org_id, property_id, properties(name, city, timezone, settings)",
    )
    .eq("code", code)
    .eq("active", true)
    .maybeSingle();
  if (error) throw error;
  if (!unit?.properties) return null;
  const today = toLocalDateString(new Date(), unit.properties.timezone);
  const { data: rows, error: stayError } = await db
    .from("reservation_units")
    .select(
      "reservations!inner(id, status, check_in, check_out, guest_token, guests(last_name, display_name), guest_registrations(first_name, last_name))",
    )
    .eq("unit_id", unit.id)
    .eq("active", true)
    .eq("reservations.status", "checked_in")
    .lte("reservations.check_in", today)
    .gte("reservations.check_out", today)
    .order("created_at", { ascending: false })
    .limit(1);
  if (stayError) throw stayError;
  return {
    db,
    unit,
    property: unit.properties,
    today,
    stay: rows[0]?.reservations ?? null,
  };
}
export type UnitVisit = NonNullable<Awaited<ReturnType<typeof unitByCode>>>;

export type OpenResult =
  | { ok: true; token: string; until: Date }
  | { ok: false; reason: "no_stay" | "wrong" | "blocked" };

/** Compara el apellido con pocos intentos por celular y por unidad. Queda anotado sin guardar la IP. */
export async function openStay(
  v: UnitVisit,
  surname: string,
  ip: string,
): Promise<OpenResult> {
  const { db, unit, stay } = v;
  if (!stay?.guest_token) return { ok: false, reason: "no_stay" };
  const ipHash = createHash("sha256").update(`${unit.id}:${ip}`).digest("hex");
  const since = new Date(Date.now() - ATTEMPTS.minutes * 60_000).toISOString();
  // Se anota antes de mirar: muchos intentos a la vez cuentan todos.
  const { data: attempt, error } = await db
    .from("qr_access_attempts")
    .insert({
      org_id: unit.org_id,
      property_id: unit.property_id,
      unit_id: unit.id,
      ip_hash: ipHash,
    })
    .select("id")
    .single();
  if (error) throw error;
  const { data: recent, error: readError } = await db
    .from("qr_access_attempts")
    .select("ip_hash")
    .eq("unit_id", unit.id)
    .eq("ok", false)
    .gte("created_at", since)
    .limit(ATTEMPTS.perUnit + 1);
  if (readError) throw readError;
  if (
    recent.length > ATTEMPTS.perUnit ||
    recent.filter((r) => r.ip_hash === ipHash).length > ATTEMPTS.perDevice
  )
    return { ok: false, reason: "blocked" };
  const people = [
    {
      lastName: stay.guests?.last_name ?? null,
      displayName: stay.guests?.display_name ?? null,
    },
    ...stay.guest_registrations.map((g) => ({
      lastName: g.last_name,
      displayName: null,
    })),
  ];
  if (!surnameMatches(surname, people)) return { ok: false, reason: "wrong" };
  await db.from("qr_access_attempts").update({ ok: true }).eq("id", attempt.id);
  // Los intentos viejos no sirven más: se borran al pasar.
  await db
    .from("qr_access_attempts")
    .delete()
    .eq("unit_id", unit.id)
    .lt("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString());
  const { check_out_time } = receptionSettings(v.property.settings);
  const checkout = localToUtc(
    stay.check_out,
    check_out_time,
    v.property.timezone,
  );
  const until =
    checkout > new Date()
      ? checkout
      : localToUtc(addDays(v.today, 1), "00:00", v.property.timezone);
  return { ok: true, token: stay.guest_token, until };
}
