// Inventario por un solo camino: toda reserva se crea, mueve, cancela o marca como no-show con
// estas funciones. Pasan por reserve_inventory() y move_reservation() (el candado de la base),
// dejan registro en audit_log y encolan la actualización de disponibilidad hacia los canales.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { addDays } from "@/domain/booking/stay";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;
type Channel = Database["public"]["Enums"]["booking_channel"];
type Status = Database["public"]["Enums"]["reservation_status"];

export type InventoryError =
  | "sin_lugar"
  | "unidad_ocupada"
  | "unidad_invalida"
  | "fechas_invalidas"
  | "tipo_invalido"
  | "estado_invalido"
  | "reserva_inexistente"
  | "desconocido";

/** Texto para mostrarle a una persona del hotel. */
export const INVENTORY_ERROR_TEXT: Record<InventoryError, string> = {
  sin_lugar: "No queda lugar de ese tipo de unidad en alguna de esas noches.",
  unidad_ocupada:
    "Esa unidad ya tiene una reserva o un bloqueo en esas fechas.",
  unidad_invalida:
    "Esa unidad no existe, no está activa o no es de este alojamiento.",
  fechas_invalidas: "La salida tiene que ser después de la llegada.",
  tipo_invalido: "Ese tipo de unidad no es de este alojamiento.",
  estado_invalido: "La reserva está cancelada, cerrada o marcada como no-show.",
  reserva_inexistente: "No encontré esa reserva.",
  desconocido: "No se pudo guardar. Probá de nuevo en un rato.",
};

const KNOWN: InventoryError[] = [
  "sin_lugar",
  "unidad_ocupada",
  "unidad_invalida",
  "fechas_invalidas",
  "tipo_invalido",
  "estado_invalido",
  "reserva_inexistente",
];

/** Traduce el error de la base (mensaje de la función o violación de la exclusión). */
export function inventoryError(
  err: { code?: string; message?: string } | null,
): InventoryError {
  if (!err) return "desconocido";
  if (err.code === "23P01") return "unidad_ocupada";
  const msg = err.message ?? "";
  return KNOWN.find((k) => msg.includes(k)) ?? "desconocido";
}

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: InventoryError; detail?: string };

export type NewReservation = {
  propertyId: string;
  unitTypeId: string;
  checkIn: string;
  checkOut: string;
  unitId?: string | null;
  channel: Channel;
  status?: "tentative" | "confirmed" | "checked_in";
  guestId?: string | null;
  opportunityId?: string | null;
  quoteId?: string | null;
  groupId?: string | null;
  ratePlanId?: string | null;
  adults?: number;
  children?: number;
  childrenAges?: number[] | null;
  externalRef?: string | null;
  otaCommissionPct?: number;
  roomRevenueCents?: number;
  extrasRevenueCents?: number;
  totalCents?: number;
  paidCents?: number;
  currency?: "ARS" | "USD";
  arrivalTime?: string | null;
  specialRequests?: string | null;
  isDemo?: boolean;
};

export type Actor = {
  userId?: string | null;
  source: "panel" | "ai" | "payment" | "import" | "channel" | "system";
};

async function audit(
  db: Db,
  orgId: string,
  actor: Actor,
  action: string,
  reservationId: string,
  diff: Record<string, unknown>,
) {
  await db.from("audit_log").insert({
    org_id: orgId,
    user_id: actor.userId ?? null,
    action,
    entity: "reservation",
    entity_id: reservationId,
    diff: { ...diff, source: actor.source } as unknown as NonNullable<Json>,
  });
}

/** Hash corto de un texto (FNV-1a), para claves de deduplicación. */
function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** Qué cambió: disponibilidad, tarifas y restricciones, o todo. Channex los recibe por separado. */
export type AriScope = "availability" | "rates" | "all";

export type AriPushOptions = {
  /** Por omisión "all" (manda disponibilidad y tarifas). */
  scope?: AriScope;
  /** Solo estos planes (tarifas). Ausente o vacío: todos los planes de esos tipos. */
  ratePlanIds?: string[];
  /** Solo estas fechas dentro de from..to (por ejemplo, un rango filtrado por día de la semana). */
  dates?: string[];
  /** No mandarlo antes de esta hora (por ejemplo, cuando vence una fecha guardada en la web). */
  notBefore?: Date;
};

/**
 * Pide a los canales que actualicen disponibilidad, tarifas o ambas en esas fechas. Lo despacha el
 * channel manager; la clave agrupa pedidos iguales de pocos segundos para no mandar de más.
 */
export async function enqueueAriPush(
  db: Db,
  orgId: string,
  propertyId: string,
  unitTypeIds: string[],
  from: string,
  to: string,
  opts: AriPushOptions = {},
) {
  const types = [...new Set(unitTypeIds)].sort();
  const scope = opts.scope ?? "all";
  const plans = [...new Set(opts.ratePlanIds ?? [])].sort();
  const dates = opts.dates?.length ? [...new Set(opts.dates)].sort() : null;
  await db.from("outbox").upsert(
    {
      org_id: orgId,
      kind: "channex_ari",
      payload: {
        property_id: propertyId,
        unit_type_ids: types,
        from,
        to,
        scope,
        ...(plans.length ? { rate_plan_ids: plans } : {}),
        ...(dates ? { dates } : {}),
      } as NonNullable<Json>,
      dedup_key: `ari:${propertyId}:${scope}:${types.join(",")}:${plans.join(",")}:${from}:${to}:${dates ? textHash(dates.join(",")) : ""}:${opts.notBefore ? `at${opts.notBefore.getTime()}` : Math.floor(Date.now() / 5000)}`,
      ...(opts.notBefore
        ? { next_attempt_at: opts.notBefore.toISOString() }
        : {}),
    },
    { onConflict: "dedup_key", ignoreDuplicates: true },
  );
}

export async function createReservation(
  db: Db,
  r: NewReservation,
  actor: Actor,
): Promise<Result<{ reservationId: string }>> {
  const payload: Record<string, unknown> = {
    channel: r.channel,
    // Con plata adentro ya no está "Sin seña" (la base cuida lo mismo en los cobros).
    status:
      (r.status ?? "tentative") === "tentative" && (r.paidCents ?? 0) > 0
        ? "confirmed"
        : (r.status ?? "tentative"),
    guest_id: r.guestId ?? null,
    opportunity_id: r.opportunityId ?? null,
    quote_id: r.quoteId ?? null,
    group_id: r.groupId ?? null,
    rate_plan_id: r.ratePlanId ?? null,
    adults: r.adults ?? 2,
    children: r.children ?? 0,
    children_ages: r.childrenAges ?? null,
    external_ref: r.externalRef ?? null,
    ota_commission_pct: r.otaCommissionPct ?? 0,
    room_revenue_cents: r.roomRevenueCents ?? r.totalCents ?? 0,
    extras_revenue_cents: r.extrasRevenueCents ?? 0,
    total_cents: r.totalCents ?? 0,
    paid_cents: r.paidCents ?? 0,
    currency: r.currency ?? "ARS",
    arrival_time: r.arrivalTime ?? null,
    special_requests: r.specialRequests ?? null,
    is_demo: r.isDemo ?? false,
  };
  // Se lee antes de reservar: si fallara después, la reserva quedaría hecha sin avisar a los canales.
  const { data: prop } = await strictReads(db)
    .from("properties")
    .select("org_id")
    .eq("id", r.propertyId)
    .maybeSingle();
  const { data, error } = await db.rpc("reserve_inventory", {
    p_property_id: r.propertyId,
    p_unit_type_id: r.unitTypeId,
    p_check_in: r.checkIn,
    p_check_out: r.checkOut,
    p_unit_id: r.unitId ?? undefined,
    p_reservation: payload as Json,
  });
  if (error || !data)
    return { ok: false, error: inventoryError(error), detail: error?.message };
  if (prop) {
    await audit(db, prop.org_id, actor, "reservation_created", data, {
      unit_type_id: r.unitTypeId,
      unit_id: r.unitId ?? null,
      check_in: r.checkIn,
      check_out: r.checkOut,
      channel: r.channel,
      status: payload.status,
    });
    await enqueueAriPush(
      db,
      prop.org_id,
      r.propertyId,
      [r.unitTypeId],
      r.checkIn,
      addDays(r.checkOut, -1), // la salida no es una noche ocupada
      { scope: "availability" },
    );
  }
  return { ok: true, value: { reservationId: data } };
}

export type Move = {
  reservationId: string;
  checkIn: string;
  checkOut: string;
  unitId?: string | null;
  unitTypeId?: string | null;
};

export async function moveReservation(
  raw: Db,
  m: Move,
  actor: Actor,
): Promise<Result<null>> {
  const db = strictReads(raw);
  const { data: before } = await db
    .from("reservations")
    .select(
      "org_id, property_id, unit_type_id, check_in, check_out, reservation_units(unit_id)",
    )
    .eq("id", m.reservationId)
    .maybeSingle();
  if (!before) return { ok: false, error: "reserva_inexistente" };
  const { data: unit } = m.unitId
    ? await db
        .from("units")
        .select("unit_type_id")
        .eq("id", m.unitId)
        .maybeSingle()
    : { data: null };
  const { error } = await db.rpc("move_reservation", {
    p_reservation_id: m.reservationId,
    p_check_in: m.checkIn,
    p_check_out: m.checkOut,
    p_unit_id: m.unitId ?? undefined,
    p_unit_type_id: m.unitTypeId ?? undefined,
  });
  if (error)
    return { ok: false, error: inventoryError(error), detail: error.message };
  // Ya se movió: si esta lectura falla queda en Sentry, pero a los canales se les avisa igual.
  const after = await db
    .from("reservations")
    .select("unit_type_id, reservation_units(unit_id)")
    .eq("id", m.reservationId)
    .single()
    .then(
      (r) => r.data,
      () => null,
    );
  const typeAfter =
    after?.unit_type_id ??
    m.unitTypeId ??
    unit?.unit_type_id ??
    before.unit_type_id;
  await audit(db, before.org_id, actor, "reservation_moved", m.reservationId, {
    from: {
      check_in: before.check_in,
      check_out: before.check_out,
      unit_type_id: before.unit_type_id,
      unit_id: before.reservation_units[0]?.unit_id ?? null,
    },
    to: {
      check_in: m.checkIn,
      check_out: m.checkOut,
      unit_type_id: typeAfter,
      unit_id: after?.reservation_units[0]?.unit_id ?? null,
    },
  });
  const from = before.check_in < m.checkIn ? before.check_in : m.checkIn;
  const to = before.check_out > m.checkOut ? before.check_out : m.checkOut;
  await enqueueAriPush(
    db,
    before.org_id,
    before.property_id,
    [before.unit_type_id, typeAfter],
    from,
    addDays(to, -1),
    { scope: "availability" },
  );
  return { ok: true, value: null };
}

const ACTIVE: Status[] = ["tentative", "confirmed", "checked_in"];

async function setStatus(
  raw: Db,
  reservationId: string,
  status: Status,
  actor: Actor,
  extra: { cancel_reason?: string; cancelled_at?: string } = {},
  from: Status[] = ACTIVE,
): Promise<Result<null>> {
  const db = strictReads(raw);
  const { data: r } = await db
    .from("reservations")
    .select("org_id, property_id, unit_type_id, check_in, check_out, status")
    .eq("id", reservationId)
    .maybeSingle();
  if (!r) return { ok: false, error: "reserva_inexistente" };
  if (!from.includes(r.status)) return { ok: false, error: "estado_invalido" };
  const { data: changed, error } = await db
    .from("reservations")
    .update({ status, ...extra })
    .eq("id", reservationId)
    .in("status", from)
    .select("id");
  if (error) return { ok: false, error: "desconocido", detail: error.message };
  // Cambió de estado mientras tanto (por ejemplo, recepción hizo el check-in).
  if (!changed.length) return { ok: false, error: "estado_invalido" };
  await audit(db, r.org_id, actor, `reservation_${status}`, reservationId, {
    from: r.status,
    to: status,
    ...extra,
  });
  // Liberar o mantener inventario cambia la disponibilidad: avisar a los canales.
  await enqueueAriPush(
    db,
    r.org_id,
    r.property_id,
    [r.unit_type_id],
    r.check_in,
    addDays(r.check_out, -1),
    { scope: "availability" },
  );
  return { ok: true, value: null };
}

export async function cancelReservation(
  db: Db,
  reservationId: string,
  reason: string,
  actor: Actor,
): Promise<Result<null>> {
  const r = await setStatus(db, reservationId, "cancelled", actor, {
    cancel_reason: reason,
    cancelled_at: new Date().toISOString(),
  });
  if (!r.ok) return r;
  // Que nadie prepare extras para quien no viene. La plata la devuelve o retiene una persona, con la
  // misma política que la seña. Las noches ya quedaron libres: si esto falla, se avisa y se sigue.
  const [orders, tasks] = await Promise.all([
    db
      .from("orders")
      .update({ status: "cancelled" })
      .eq("reservation_id", reservationId)
      .in("status", ["requested", "confirmed"]),
    db
      .from("tasks")
      .update({ status: "cancelled" })
      .eq("reservation_id", reservationId)
      .or("source_ref.like.web-extras:%,source_ref.like.order:%")
      .in("status", ["open", "in_progress"]),
  ]);
  const failed = orders.error ?? tasks.error;
  if (failed)
    console.error("extras de la reserva cancelada", reservationId, failed);
  return r;
}

/** Libera las noches y cierra la cuenta: la seña queda retenida y no se cobra nada más. */
export async function markNoShow(
  db: Db,
  reservationId: string,
  actor: Actor,
): Promise<Result<null>> {
  const r = await setStatus(db, reservationId, "no_show", actor, {}, [
    "tentative",
    "confirmed",
  ]);
  if (!r.ok) return r;
  const { error } = await db.rpc("settle_no_show", {
    p_reservation_id: reservationId,
    p_user: actor.userId ?? undefined,
  });
  if (error) return { ok: false, error: "desconocido", detail: error.message };
  return r;
}

/** Pasa una reserva tentativa a confirmada (seña o garantía). No cambia el inventario. */
export async function confirmReservation(
  raw: Db,
  reservationId: string,
  actor: Actor,
): Promise<Result<null>> {
  const db = strictReads(raw);
  const { data: r } = await db
    .from("reservations")
    .select("org_id, status")
    .eq("id", reservationId)
    .maybeSingle();
  if (!r) return { ok: false, error: "reserva_inexistente" };
  if (r.status === "confirmed") return { ok: true, value: null };
  if (r.status !== "tentative") return { ok: false, error: "estado_invalido" };
  const { error } = await db
    .from("reservations")
    .update({ status: "confirmed" })
    .eq("id", reservationId)
    .eq("status", "tentative");
  if (error) return { ok: false, error: "desconocido", detail: error.message };
  await audit(db, r.org_id, actor, "reservation_confirmed", reservationId, {
    from: "tentative",
  });
  return { ok: true, value: null };
}
