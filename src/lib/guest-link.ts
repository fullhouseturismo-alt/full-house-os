// Estadía a partir del link del huésped (/g/<token>). El token tiene 48 caracteres al azar: quien
// lo tiene es el huésped. Se muestra lo mínimo.
import "server-only";
import { addDays } from "@/domain/booking/stay";
import { receptionSettings } from "@/domain/pms/reception-settings";
import { toLocalDateString } from "@/lib/dates";
import { createServiceClient } from "@/lib/supabase/service";

export async function guestStay(token: string) {
  if (!/^[0-9a-f]{48}$/.test(token)) return null;
  const db = createServiceClient();
  const { data: r, error } = await db
    .from("reservations")
    .select(
      "id, org_id, property_id, guest_id, check_in, check_out, adults, children, status, arrival_time, guests(display_name, first_name), unit_types(name), properties(name, city, timezone, settings), guest_registrations(id, first_name)",
    )
    .eq("guest_token", token)
    .maybeSingle();
  if (error) throw error;
  if (!r?.properties) return null;
  const today = toLocalDateString(new Date(), r.properties.timezone);
  // El link deja de mostrar datos una semana después de la salida.
  if (addDays(r.check_out, 7) < today) return null;
  const active =
    r.status === "tentative" ||
    r.status === "confirmed" ||
    r.status === "checked_in";
  return {
    db,
    reservation: r,
    property: r.properties,
    settings: receptionSettings(r.properties.settings),
    today,
    completed: r.guest_registrations.length > 0,
    /** Se puede completar hasta el día de salida. */
    open: active && r.check_out >= today,
  };
}
