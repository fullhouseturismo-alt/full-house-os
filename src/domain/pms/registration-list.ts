// Lista de pasajeros por fecha de llegada, para mirar en pantalla o exportar al municipio.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { fetchAllPages } from "@/lib/supabase/pages";
import { DOCUMENT_TYPES, type DocumentType } from "./registrations";

export async function listRegistrations(
  db: SupabaseClient<Database>,
  propertyId: string,
  from: string,
  to: string,
) {
  const { data, error } = await fetchAllPages((a, b) =>
    db
      .from("guest_registrations")
      .select(
        "id, first_name, last_name, document_type, nationality, birth_date, address, vehicle_plate, extra, is_primary, completed_via, reservation_id, reservations!inner(check_in, check_out, reservation_units(units(name)))",
      )
      .eq("property_id", propertyId)
      .gte("reservations.check_in", from)
      .lte("reservations.check_in", to)
      .order("id")
      .range(a, b),
  );
  if (error) throw error;
  return data
    .map((g) => {
      const extra = (g.extra ?? {}) as Record<string, string>;
      return {
        id: g.id,
        reservationId: g.reservation_id,
        lastName: g.last_name,
        firstName: g.first_name,
        documentType: DOCUMENT_TYPES[g.document_type as DocumentType] ?? "",
        nationality: g.nationality ?? "",
        birthDate: g.birth_date ?? "",
        address: g.address ?? "",
        plate: g.vehicle_plate ?? "",
        occupation: extra.occupation ?? "",
        origin: extra.origin ?? "",
        destination: extra.destination ?? "",
        checkIn: g.reservations.check_in,
        checkOut: g.reservations.check_out,
        unit: g.reservations.reservation_units[0]?.units?.name ?? "",
        isPrimary: g.is_primary,
        online: g.completed_via === "online",
      };
    })
    .sort(
      (a, b) =>
        a.checkIn.localeCompare(b.checkIn) ||
        a.reservationId.localeCompare(b.reservationId) ||
        Number(b.isPrimary) - Number(a.isPrimary),
    );
}
export type RegistrationRow = Awaited<
  ReturnType<typeof listRegistrations>
>[number];
