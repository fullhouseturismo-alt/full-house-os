// Huésped alojado en el hotel descartable: reserva con check-in hecho y su unidad ocupada.
import type { Db } from "./supabase";
import type { WebHotel } from "./web-hotel";

export type TestStay = {
  guestId: string;
  reservationId: string;
  unitId: string;
  unitName: string;
  code: string;
  token: string;
};

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

export async function seedInHouse(
  db: Db,
  h: WebHotel,
  o: {
    firstName?: string;
    lastName?: string;
    from?: number;
    nights?: number;
    children?: number;
    status?: "checked_in" | "confirmed";
    unitId?: string;
  } = {},
): Promise<TestStay> {
  const {
    firstName = "Paula",
    lastName = "Giménez",
    from = -1,
    nights = 3,
  } = o;
  const base = { org_id: h.orgId, property_id: h.propertyId };
  const unit = await must(
    o.unitId
      ? db.from("units").select("id, name, code").eq("id", o.unitId).single()
      : db
          .from("units")
          .select("id, name, code")
          .eq("property_id", h.propertyId)
          .order("name")
          .limit(1)
          .single(),
  );
  const guest = await must(
    db
      .from("guests")
      .insert({
        org_id: h.orgId,
        first_name: firstName,
        last_name: lastName,
        display_name: `${firstName} ${lastName}`,
        is_demo: true,
      })
      .select("id")
      .single(),
  );
  const r = await must(
    db
      .from("reservations")
      .insert({
        ...base,
        guest_id: guest.id,
        unit_type_id: h.typeId,
        check_in: h.day(from),
        check_out: h.day(from + nights),
        adults: 2,
        children: o.children ?? 0,
        status: o.status ?? "checked_in",
        channel: "direct_web",
        total_cents: 300_000_00,
        currency: "ARS",
        is_demo: true,
      })
      .select("id, guest_token")
      .single(),
  );
  await must(
    db
      .from("reservation_units")
      .insert({
        ...base,
        reservation_id: r.id,
        unit_id: unit.id,
        stay: `[${h.day(from)},${h.day(from + nights)})`,
      })
      .select("id"),
  );
  return {
    guestId: guest.id,
    reservationId: r.id,
    unitId: unit.id,
    unitName: unit.name,
    code: unit.code!,
    token: r.guest_token!,
  };
}
