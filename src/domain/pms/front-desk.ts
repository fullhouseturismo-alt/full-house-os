// Check-in y check-out en el mostrador. La unidad se asigna por el candado (moveReservation) y el
// cambio de estado lo hace la base con todas sus reglas. Acá se suman historial, eventos y canales.
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/domain/booking/stay";
import { track } from "@/domain/events/track";
import type { Database, Json } from "@/lib/supabase/database.types";
import { deskError, type DeskError } from "./errors";
import { enqueueAriPush, INVENTORY_ERROR_TEXT, moveReservation } from "./inventory";
import { DESK_ERROR_TEXT } from "./errors";

type Db = SupabaseClient<Database>;
type Outcome<T> = { ok: true; value: T } | { ok: false; error: DeskError | "candado"; message: string };

const fail = (error: DeskError): Outcome<never> => ({ ok: false, error, message: DESK_ERROR_TEXT[error] });

async function load(db: Db, id: string) {
  const { data } = await db
    .from("reservations")
    .select("id, org_id, property_id, guest_id, unit_type_id, check_in, check_out, status, channel, total_cents, currency, reservation_units(unit_id)")
    .eq("id", id)
    .maybeSingle();
  return data;
}

async function audit(db: Db, orgId: string, userId: string, action: string, id: string, diff: Record<string, Json>) {
  await db.from("audit_log").insert({ org_id: orgId, user_id: userId, action, entity: "reservation", entity_id: id, diff: { ...diff, source: "panel" } });
}

export async function checkIn(
  db: Db,
  input: { reservationId: string; unitId: string | null; keyInfo: string | null; allowDirty: boolean; today: string; userId: string },
): Promise<Outcome<null>> {
  const r = await load(db, input.reservationId);
  if (!r) return fail("reserva_inexistente");
  if (r.status !== "confirmed") return fail("estado_invalido");
  const current = r.reservation_units[0]?.unit_id ?? null;
  if (input.unitId && input.unitId !== current) {
    const moved = await moveReservation(
      db,
      { reservationId: r.id, checkIn: r.check_in, checkOut: r.check_out, unitId: input.unitId },
      { userId: input.userId, source: "panel" },
    );
    if (!moved.ok) return { ok: false, error: "candado", message: INVENTORY_ERROR_TEXT[moved.error] };
  }
  const { error } = await db.rpc("check_in_reservation", {
    p_reservation_id: r.id,
    p_today: input.today,
    p_key_info: input.keyInfo ?? undefined,
    p_allow_dirty: input.allowDirty,
    p_user: input.userId,
  });
  if (error) return fail(deskError(error));
  await audit(db, r.org_id, input.userId, "reservation_checked_in", r.id, { from: "confirmed", to: "checked_in" });
  await track(db, {
    orgId: r.org_id,
    propertyId: r.property_id,
    guestId: r.guest_id,
    name: "checked_in",
    dedupKey: `checked_in:${r.id}`,
    source: "panel",
    properties: { reservation_id: r.id },
  });
  return { ok: true, value: null };
}

export async function checkOut(
  db: Db,
  input: { reservationId: string; allowBalance: boolean; reason: string | null; userId: string },
): Promise<Outcome<{ balanceCents: number }>> {
  const r = await load(db, input.reservationId);
  if (!r) return fail("reserva_inexistente");
  const { data, error } = await db.rpc("check_out_reservation", {
    p_reservation_id: r.id,
    p_allow_balance: input.allowBalance,
    p_reason: input.reason ?? undefined,
    p_user: input.userId,
  });
  if (error) return fail(deskError(error));
  const balance = Number(data ?? 0);
  await audit(db, r.org_id, input.userId, "reservation_checked_out", r.id, {
    from: "checked_in",
    to: "checked_out",
    ...(balance !== 0 ? { balance_cents: balance, reason: input.reason } : {}),
  });
  await track(db, {
    orgId: r.org_id,
    propertyId: r.property_id,
    guestId: r.guest_id,
    name: "checked_out",
    dedupKey: `checked_out:${r.id}`,
    source: "panel",
    valueCents: Number(r.total_cents),
    currency: r.currency === "USD" ? "USD" : "ARS",
    properties: { reservation_id: r.id },
  });
  // Si se fue antes, las noches que quedaban vuelven a estar libres: avisar a los canales.
  await enqueueAriPush(db, r.org_id, r.property_id, [r.unit_type_id], r.check_in, addDays(r.check_out, -1), { scope: "availability" });
  return { ok: true, value: { balanceCents: balance } };
}
