// Reservas que entran desde Channex (revisiones de Booking, Airbnb, Expedia, Despegar, etc.).
// Cada revisión se aplica por el candado:
// - new: una reserva confirmada por habitación (varias habitaciones = grupo), con canal OTA,
//   comisión, huésped sin duplicar y montos en centavos. createReservation (reserve_inventory).
// - modified: moveReservation si cambian fechas o tipo, y se actualizan montos y personas.
// - cancelled: cancelReservation de todas las habitaciones.
// Si el candado dice que no hay lugar, la OTA ya vendió: la reserva es real. Se guarda con
// register_ota_overbooking (confirmada, sin unidad, con alerta en la misma transacción), se crea
// tarea urgente, evento overbooking_alert, aviso URGENTE y sugerencias de reubicación.
// Idempotente: cada habitación tiene su channex_booking_id (id de la reserva en Channex, con
// "#2", "#3"... desde la segunda habitación); una revisión repetida no crea nada.
// El reconocimiento (ack) a Channex lo hace quien llama, solo si esto terminó bien.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import {
  cancelReservation,
  createReservation,
  enqueueAriPush,
  moveReservation,
  type Actor,
  type InventoryError,
} from "@/domain/pms/inventory";
import { findOrCreateGuest } from "@/domain/pms/guests";
import type { Database, Json } from "@/lib/supabase/database.types";
import type {
  BookingRevision,
  RevisionRoom,
} from "@/integrations/channex/types";
import { decimalToCents } from "@/integrations/channex/types";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;
type Channel = Database["public"]["Enums"]["booking_channel"];
type Reservation = Database["public"]["Tables"]["reservations"]["Row"];

const ACTOR: Actor = { source: "channel" };
const ACTIVE = ["tentative", "confirmed", "checked_in"] as const;

/** Avisos que dispara el flujo (inyectados: el dominio no llama APIs). */
export type ChannelNotices = {
  manager: (n: {
    orgId: string;
    propertyId: string;
    guestId: string | null;
    kind: "channel" | "overbooking";
    text: string;
  }) => Promise<void>;
};

export type RoomResult =
  | {
      index: number;
      action: "created" | "modified" | "unchanged" | "cancelled" | "duplicate";
      reservationId: string;
    }
  | {
      index: number;
      action: "overbooked";
      reservationId: string;
      alertId: string;
      taskId: string | null;
    };

export type RevisionOutcome =
  | {
      status: "processed";
      revisionStatus: "new" | "modified" | "cancelled";
      rooms: RoomResult[];
    }
  | { status: "ignored"; reason: string; ack: boolean }
  | { status: "unmapped"; reason: string };

/** Canal nuestro según el nombre de la OTA que manda Channex. */
export function channelFromOta(otaName: string | null | undefined): Channel {
  const n = (otaName ?? "").toLowerCase();
  if (n.includes("booking.com") || n === "booking" || n.startsWith("booking"))
    return "booking";
  if (n.includes("airbnb")) return "airbnb";
  if (n.includes("expedia") || n.includes("hotels.com")) return "expedia";
  if (n.includes("despegar") || n.includes("decolar")) return "despegar";
  if (n.includes("google")) return "google";
  if (n.includes("agoda")) return "agoda";
  if (n.includes("hostelworld")) return "hostelworld";
  return "other";
}

/** Clave de cada habitación: el id de la reserva en Channex y "#n" desde la segunda. */
export function roomKey(bookingId: string, index: number): string {
  return index === 0 ? bookingId : `${bookingId}#${index + 1}`;
}

/** Comisión en % con dos decimales a partir de los montos de la OTA (sin float para la plata). */
export function commissionPct(
  commissionCents: number,
  totalCents: number,
): number {
  if (commissionCents <= 0 || totalCents <= 0) return 0;
  const basisPoints =
    (BigInt(commissionCents) * 10_000n + BigInt(totalCents) / 2n) /
    BigInt(totalCents);
  return Math.min(99.99, Number(basisPoints) / 100);
}

/** Comisión configurada en el alojamiento: settings.ota_commission_pct.<canal>. */
export function configuredCommission(
  settings: Json | null | undefined,
  channel: Channel,
): number {
  const s = (settings ?? {}) as {
    ota_commission_pct?: Record<string, unknown>;
  };
  const v = Number(s.ota_commission_pct?.[channel]);
  return Number.isFinite(v) && v >= 0 && v < 100 ? v : 0;
}

/** Monto de una habitación: el total que manda la OTA o la suma de las noches. */
export function roomCents(room: RevisionRoom): number {
  if (room.amount != null && room.amount !== "")
    return decimalToCents(room.amount);
  return Object.values(room.days ?? {}).reduce(
    (s, v) => s + decimalToCents(v),
    0,
  );
}

type Context = {
  orgId: string;
  propertyId: string;
  propertyName: string;
  propertyCurrency: "ARS" | "USD";
  settings: Json;
  isDemo: boolean;
  unitTypeByRoomType: Map<string, string>;
  ratePlanByExternal: Map<string, string>;
};

async function loadContext(
  raw: Db,
  externalPropertyId: string,
): Promise<Context | null> {
  const db = strictReads(raw);
  const { data: conn } = await db
    .from("channel_connections")
    .select(
      "id, org_id, property_id, status, properties(name, currency, settings, is_demo)",
    )
    .eq("provider", "channex")
    .eq("external_property_id", externalPropertyId)
    .maybeSingle();
  if (!conn || conn.status === "disconnected" || !conn.properties) return null;
  const { data: maps } = await db
    .from("channel_mappings")
    .select("local_kind, local_id, external_id")
    .eq("connection_id", conn.id);
  const unitTypeByRoomType = new Map<string, string>();
  const ratePlanByExternal = new Map<string, string>();
  for (const m of maps ?? []) {
    if (m.local_kind === "unit_type")
      unitTypeByRoomType.set(m.external_id, m.local_id);
    else ratePlanByExternal.set(m.external_id, m.local_id);
  }
  return {
    orgId: conn.org_id,
    propertyId: conn.property_id,
    propertyName: conn.properties.name,
    propertyCurrency: conn.properties.currency === "USD" ? "USD" : "ARS",
    settings: conn.properties.settings,
    isDemo: conn.properties.is_demo,
    unitTypeByRoomType,
    ratePlanByExternal,
  };
}

type RoomPlan = {
  index: number;
  key: string;
  unitTypeId: string;
  ratePlanId: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  childrenAges: number[] | null;
  roomCents: number;
  extrasCents: number;
  totalCents: number;
};

function shortDate(d: string): string {
  const [, m, day] = d.split("-");
  return `${Number(day)}/${Number(m)}`;
}

function money(cents: number, currency: string): string {
  const whole = Math.round(cents / 100);
  return `${currency === "USD" ? "US$" : "$"} ${whole.toLocaleString("es-AR")}`;
}

/** Arma lo que se va a guardar de cada habitación. Null si hay una habitación sin mapear. */
function planRooms(
  rev: BookingRevision["attributes"],
  ctx: Context,
): RoomPlan[] | { unmapped: string } {
  const rooms =
    rev.rooms.length > 0
      ? rev.rooms
      : [
          {
            checkin_date: rev.arrival_date ?? "",
            checkout_date: rev.departure_date ?? "",
            room_type_id: null,
            rate_plan_id: null,
            amount: rev.amount ?? null,
            occupancy: rev.occupancy ?? null,
          } as RevisionRoom,
        ];
  const sumRooms = rooms.reduce((s, r) => s + roomCents(r), 0);
  const total = rev.amount != null ? decimalToCents(rev.amount) : sumRooms;
  const extras = Math.max(0, total - sumRooms);
  const out: RoomPlan[] = [];
  for (const [index, r] of rooms.entries()) {
    const unitTypeId = r.room_type_id
      ? ctx.unitTypeByRoomType.get(r.room_type_id)
      : undefined;
    if (!unitTypeId)
      return {
        unmapped: `habitación ${index + 1} con tipo sin mapear (${r.room_type_id ?? "sin tipo"})`,
      };
    const room = roomCents(r);
    const occ = r.occupancy ?? rev.occupancy ?? null;
    const ages =
      occ?.ages && occ.ages.length > 0
        ? occ.ages.filter((a) => a >= 0 && a < 18)
        : null;
    out.push({
      index,
      key: roomKey(rev.booking_id, index),
      unitTypeId,
      ratePlanId: r.rate_plan_id
        ? (ctx.ratePlanByExternal.get(r.rate_plan_id) ?? null)
        : null,
      checkIn: r.checkin_date || rev.arrival_date || "",
      checkOut: r.checkout_date || rev.departure_date || "",
      adults: Math.max(1, occ?.adults ?? 2),
      children: (occ?.children ?? 0) + (occ?.infants ?? 0),
      childrenAges: ages,
      roomCents: room,
      // Servicios fuera de las habitaciones (desayuno, limpieza): van en la primera.
      extrasCents: index === 0 ? extras : 0,
      totalCents: room + (index === 0 ? extras : 0),
    });
  }
  return out;
}

async function existingRooms(
  raw: Db,
  bookingId: string,
): Promise<Reservation[]> {
  const db = strictReads(raw);
  const { data } = await db
    .from("reservations")
    .select("*")
    .like("channex_booking_id", `${bookingId}%`);
  // Las claves archivadas (con "~") son habitaciones viejas reemplazadas: no cuentan.
  return (data ?? []).filter((r) => !r.channex_booking_id?.includes("~"));
}

/** Unidades libres para reubicar: mismo tipo o tipos con igual o mayor capacidad. */
export async function relocationOptions(
  raw: Db,
  propertyId: string,
  unitTypeId: string,
  checkIn: string,
  checkOut: string,
  excludeReservationId: string,
): Promise<
  {
    unitTypeId: string;
    unitType: string;
    units: { id: string; name: string }[];
  }[]
> {
  const db = strictReads(raw);
  const { data: types } = await db
    .from("unit_types")
    .select("id, name, max_occupancy")
    .eq("property_id", propertyId);
  const base = types?.find((t) => t.id === unitTypeId);
  if (!types || !base) return [];
  const candidates = types
    .filter((t) => t.id === unitTypeId || t.max_occupancy >= base.max_occupancy)
    .sort((a, b) =>
      a.id === unitTypeId
        ? -1
        : b.id === unitTypeId
          ? 1
          : a.max_occupancy - b.max_occupancy,
    );
  const out: {
    unitTypeId: string;
    unitType: string;
    units: { id: string; name: string }[];
  }[] = [];
  for (const t of candidates) {
    const { data: free } = await db.rpc("inventory_free", {
      p_unit_type_id: t.id,
      p_check_in: checkIn,
      p_check_out: checkOut,
      p_exclude: excludeReservationId,
    });
    if ((free ?? 0) < 1) continue;
    const { data: units } = await db
      .from("units")
      .select("id, name")
      .eq("unit_type_id", t.id)
      .eq("active", true)
      .order("name");
    const freeUnits: { id: string; name: string }[] = [];
    for (const u of units ?? []) {
      const { data: ok } = await db.rpc("unit_is_free", {
        p_unit_id: u.id,
        p_check_in: checkIn,
        p_check_out: checkOut,
      });
      if (ok) freeUnits.push(u);
    }
    if (freeUnits.length > 0)
      out.push({ unitTypeId: t.id, unitType: t.name, units: freeUnits });
  }
  return out;
}

async function registerOverbooking(
  db: Db,
  ctx: Context,
  rev: BookingRevision["attributes"],
  revisionId: string,
  room: RoomPlan,
  base: Record<string, unknown>,
  guest: { id: string | null; name: string },
  channel: Channel,
  error: InventoryError,
  notices: ChannelNotices,
  existingReservationId: string | null,
): Promise<RoomResult> {
  const { data, error: rpcError } = await db.rpc("register_ota_overbooking", {
    p_property_id: ctx.propertyId,
    p_unit_type_id: room.unitTypeId,
    p_check_in: room.checkIn,
    p_check_out: room.checkOut,
    p_reservation: { ...base, channex_booking_id: room.key } as Json,
    p_existing_reservation_id: existingReservationId ?? undefined,
    p_notes: `Reserva de ${rev.ota_name ?? "OTA"} ${rev.unique_id ?? rev.booking_id} sin lugar (${error}).`,
  });
  if (rpcError || !data)
    throw rpcError ?? new Error("No se registró el choque");
  const r = data as {
    reservation_id: string;
    alert_id: string;
    conflicting_reservation_id: string | null;
  };

  const { data: type } = await db
    .from("unit_types")
    .select("name")
    .eq("id", room.unitTypeId)
    .single();
  const stay = `${type?.name ?? "unidad"}, del ${shortDate(room.checkIn)} al ${shortDate(room.checkOut)}`;
  // El choque ya quedó registrado: si falla esta búsqueda se avisa igual, sin decir que no hay lugar.
  const options = await relocationOptions(
    db,
    ctx.propertyId,
    room.unitTypeId,
    room.checkIn,
    room.checkOut,
    r.reservation_id,
  ).catch(() => null);
  const optionsText = !options
    ? "No se pudo revisar qué unidades están libres: fijate en el calendario."
    : options.length > 0
      ? options
          .map((o) => `${o.unitType}: ${o.units.map((u) => u.name).join(", ")}`)
          .join(" | ")
      : "No hay unidades libres del mismo tipo ni de tipos más grandes en esas fechas: hay que reubicar fuera o hablar con la OTA.";
  await db
    .from("overbooking_alerts")
    .update({
      notes: `Reserva de ${rev.ota_name ?? "OTA"} ${rev.unique_id ?? rev.booking_id} sin lugar (${error}). Opciones libres: ${optionsText}`,
    })
    .eq("id", r.alert_id);

  const { data: task } = await db
    .from("tasks")
    .insert({
      org_id: ctx.orgId,
      property_id: ctx.propertyId,
      type: "overbooking",
      priority: "urgent",
      origin: "system",
      reservation_id: r.reservation_id,
      source_ref: `channex:${room.key}`,
      title: `Reserva de ${rev.ota_name ?? "OTA"} sin lugar: ${guest.name} (${stay})`,
      details: `La OTA ya vendió y el huésped tiene la reserva confirmada. Quedó cargada sin unidad asignada. Opciones libres: ${optionsText}. Asigná una unidad o reubicá y avisale al huésped.`,
      due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    })
    .select("id")
    .single();
  await track(db, {
    orgId: ctx.orgId,
    propertyId: ctx.propertyId,
    guestId: guest.id,
    name: "overbooking_alert",
    dedupKey: `overbooking:channex:${revisionId}:${room.index}`,
    source: "provider",
    channel,
    confidence: "verified",
    valueCents: room.totalCents,
    currency: base.currency as "ARS" | "USD",
    properties: {
      reservation_id: r.reservation_id,
      conflicting_reservation_id: r.conflicting_reservation_id,
      alert_id: r.alert_id,
      task_id: task?.id,
      channex_booking_id: room.key,
      revision_id: revisionId,
      error,
      options: options as unknown as Json,
    },
  });
  await notices.manager({
    orgId: ctx.orgId,
    propertyId: ctx.propertyId,
    guestId: guest.id,
    kind: "overbooking",
    text: `URGENTE: entró una reserva de ${rev.ota_name ?? "una OTA"} para ${stay} (${guest.name}) y no hay lugar. La reserva es real y quedó sin unidad. Opciones: ${optionsText}`,
  });
  if (!existingReservationId)
    await track(db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: guest.id,
      name: "ota_reservation_received",
      dedupKey: `ota_reservation_received:${room.key}`,
      source: "provider",
      channel,
      confidence: "verified",
      valueCents: room.totalCents,
      currency: base.currency as "ARS" | "USD",
      properties: {
        reservation_id: r.reservation_id,
        channex_booking_id: room.key,
        revision_id: revisionId,
        ota: rev.ota_name ?? "OTA",
        overbooked: true,
      },
    });
  // La disponibilidad de esas noches pasó a 0 (o menos): avisar a los canales ya.
  await enqueueAriPush(
    db,
    ctx.orgId,
    ctx.propertyId,
    [room.unitTypeId],
    room.checkIn,
    room.checkOut,
    { scope: "availability" },
  );
  return {
    index: room.index,
    action: "overbooked",
    reservationId: r.reservation_id,
    alertId: r.alert_id,
    taskId: task?.id ?? null,
  };
}

/** Aplica una revisión de Channex. No hace el ack: eso lo decide quien llama. */
export async function applyBookingRevision(
  db: Db,
  revision: BookingRevision,
  notices: ChannelNotices,
): Promise<RevisionOutcome> {
  const rev = revision.attributes;
  const revisionId = revision.id;
  // Los ids de Channex son uuids: cualquier otra cosa no se usa en consultas.
  if (
    !/^[0-9a-f-]{36}$/i.test(rev.booking_id) ||
    !/^[0-9a-f-]{36}$/i.test(rev.property_id)
  )
    return { status: "ignored", reason: "ids inválidos", ack: false };
  const ctx = await loadContext(db, rev.property_id);
  // Propiedad que no es nuestra: sin ack, para que Channex avise si nadie la toma.
  if (!ctx)
    return { status: "ignored", reason: "propiedad sin conexión", ack: false };

  const channel = channelFromOta(rev.ota_name);
  const existing = await existingRooms(db, rev.booking_id);
  const guestName =
    [rev.customer?.name, rev.customer?.surname]
      .filter(Boolean)
      .join(" ")
      .trim() || "Huésped";
  const otaLabel = rev.ota_name ?? "OTA";
  const code = rev.unique_id ?? rev.ota_reservation_code ?? rev.booking_id;

  // ---------- Cancelada ----------
  if (rev.status === "cancelled") {
    const rooms: RoomResult[] = [];
    if (existing.length === 0)
      return {
        status: "ignored",
        reason: "cancelación de una reserva que no está",
        ack: true,
      };
    for (const r of existing.sort((a, b) =>
      (a.channex_booking_id ?? "").localeCompare(b.channex_booking_id ?? ""),
    )) {
      const index = Number((r.channex_booking_id ?? "").split("#")[1] ?? 1) - 1;
      if (!(ACTIVE as readonly string[]).includes(r.status)) {
        rooms.push({ index, action: "duplicate", reservationId: r.id });
        continue;
      }
      const c = await cancelReservation(
        db,
        r.id,
        `Cancelada en ${otaLabel}`,
        ACTOR,
      );
      if (!c.ok && c.error !== "estado_invalido")
        throw new Error(`No se pudo cancelar: ${c.error}`);
      await db
        .from("overbooking_alerts")
        .update({
          resolution: "cancelled_by_ota",
          resolved_at: new Date().toISOString(),
        })
        .eq("reservation_id", r.id)
        .eq("resolution", "pending");
      rooms.push({ index, action: "cancelled", reservationId: r.id });
      await track(db, {
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        guestId: r.guest_id,
        name: "reservation_cancelled",
        dedupKey: `reservation_cancelled:${r.id}`,
        source: "provider",
        channel,
        confidence: "verified",
        valueCents: Number(r.total_cents),
        currency: r.currency === "USD" ? "USD" : "ARS",
        properties: {
          reservation_id: r.id,
          channex_booking_id: r.channex_booking_id,
          revision_id: revisionId,
          ota: otaLabel,
        },
      });
    }
    if (rooms.some((r) => r.action === "cancelled"))
      await notices.manager({
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        guestId: existing[0].guest_id,
        kind: "channel",
        text: `${otaLabel} canceló la reserva ${code} de ${guestName} (${shortDate(existing[0].check_in)} al ${shortDate(existing[0].check_out)}). Las noches quedaron libres.`,
      });
    return { status: "processed", revisionStatus: "cancelled", rooms };
  }

  // ---------- Nueva o modificada ----------
  const planned = planRooms(rev, ctx);
  if ("unmapped" in planned) {
    // Sin mapeo no se sabe qué tipo descontar: tarea urgente (una por reserva) y sin ack, así
    // Channex la sigue ofreciendo y entra sola cuando se complete el mapeo.
    const ref = `channex-unmapped:${rev.booking_id}`;
    const { data: open } = await db
      .from("tasks")
      .select("id")
      .eq("property_id", ctx.propertyId)
      .eq("source_ref", ref)
      .maybeSingle();
    if (!open) {
      await db.from("tasks").insert({
        org_id: ctx.orgId,
        property_id: ctx.propertyId,
        type: "overbooking",
        priority: "urgent",
        origin: "system",
        source_ref: ref,
        title: `Reserva de ${otaLabel} sin mapear: ${guestName}`,
        details: `Entró la reserva ${code} pero tiene una ${planned.unmapped}. Completá el mapeo en Canales: la reserva entra sola en unos minutos.`,
        due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
      });
      await notices.manager({
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        guestId: null,
        kind: "overbooking",
        text: `URGENTE: entró una reserva de ${otaLabel} (${code}) que no se pudo cargar porque falta el mapeo de un tipo de unidad. Revisá Canales.`,
      });
    }
    return { status: "unmapped", reason: planned.unmapped };
  }

  const otaCurrency = (rev.currency ?? "").toUpperCase();
  const currency: "ARS" | "USD" =
    otaCurrency === "USD" || otaCurrency === "ARS"
      ? otaCurrency
      : ctx.propertyCurrency;
  const totalCents = planned.reduce((s, r) => s + r.totalCents, 0);
  const commissionCents =
    rev.ota_commission != null ? decimalToCents(rev.ota_commission) : 0;
  const commission =
    commissionCents > 0
      ? commissionPct(commissionCents, totalCents)
      : configuredCommission(ctx.settings, channel);
  const notes =
    [
      rev.notes?.trim(),
      otaCurrency && otaCurrency !== currency
        ? `Montos informados por la OTA en ${otaCurrency}.`
        : null,
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 2000) || null;

  const guest = existing[0]?.guest_id
    ? { id: existing[0].guest_id, name: guestName }
    : {
        id: (
          await findOrCreateGuest(db, ctx.orgId, {
            name: guestName,
            phone: rev.customer?.phone ?? null,
            email: rev.customer?.mail ?? null,
            isDemo: ctx.isDemo,
          })
        ).guestId,
        name: guestName,
      };

  // Grupo si hay varias habitaciones (se reusa el que ya tenga la reserva).
  let groupId: string | null =
    existing.find((r) => r.group_id)?.group_id ?? null;
  if (!groupId && planned.length > 1) {
    const { data: g, error } = await db
      .from("reservation_groups")
      .insert({
        org_id: ctx.orgId,
        property_id: ctx.propertyId,
        name: `${guestName} (${otaLabel} ${code})`.slice(0, 120),
        contact_guest_id: guest.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    groupId = g.id;
  }

  const results: RoomResult[] = [];
  for (const room of planned) {
    const base = {
      channel,
      status: "confirmed",
      guest_id: guest.id,
      group_id: groupId,
      rate_plan_id: room.ratePlanId,
      adults: room.adults,
      children: room.children,
      children_ages: room.childrenAges,
      external_ref: code,
      ota_commission_pct: commission,
      room_revenue_cents: room.roomCents,
      extras_revenue_cents: room.extrasCents,
      total_cents: room.totalCents,
      paid_cents: 0,
      currency,
      arrival_time:
        rev.arrival_hour && /^\d{1,2}:\d{2}$/.test(rev.arrival_hour)
          ? rev.arrival_hour
          : null,
      special_requests: room.index === 0 ? notes : null,
      is_demo: ctx.isDemo,
    };
    const current = existing.find((r) => r.channex_booking_id === room.key);

    if (current && (ACTIVE as readonly string[]).includes(current.status)) {
      // Ya existe y está activa: si es la misma revisión "new" repetida, no hay nada que hacer.
      const sameStay =
        current.check_in === room.checkIn &&
        current.check_out === room.checkOut &&
        current.unit_type_id === room.unitTypeId;
      if (!sameStay) {
        const moved = await moveReservation(
          db,
          {
            reservationId: current.id,
            checkIn: room.checkIn,
            checkOut: room.checkOut,
            unitTypeId: room.unitTypeId,
          },
          ACTOR,
        );
        if (!moved.ok) {
          if (moved.error === "sin_lugar" || moved.error === "unidad_ocupada") {
            results.push(
              await registerOverbooking(
                db,
                ctx,
                rev,
                revisionId,
                room,
                base,
                guest,
                channel,
                moved.error,
                notices,
                current.id,
              ),
            );
            await updateAmounts(db, current.id, base);
            continue;
          }
          throw new Error(
            `No se pudo mover la reserva ${current.id}: ${moved.error}`,
          );
        }
      }
      const changedAmounts =
        Number(current.total_cents) !== room.totalCents ||
        current.adults !== room.adults ||
        current.children !== room.children;
      if (changedAmounts) await updateAmounts(db, current.id, base);
      const action =
        sameStay && !changedAmounts
          ? rev.status === "new"
            ? "duplicate"
            : "unchanged"
          : "modified";
      results.push({ index: room.index, action, reservationId: current.id });
      if (action === "modified")
        await track(db, {
          orgId: ctx.orgId,
          propertyId: ctx.propertyId,
          guestId: guest.id,
          name: "reservation_modified",
          dedupKey: `reservation_modified:${current.id}:${revisionId}`,
          source: "provider",
          channel,
          confidence: "verified",
          valueCents: room.totalCents,
          currency,
          properties: {
            reservation_id: current.id,
            channex_booking_id: room.key,
            revision_id: revisionId,
            ota: otaLabel,
          },
        });
      continue;
    }

    if (current) {
      // La habitación estaba cancelada y la OTA la reactiva: se libera la clave vieja.
      await db
        .from("reservations")
        .update({ channex_booking_id: `${room.key}~${current.id.slice(0, 8)}` })
        .eq("id", current.id);
    }

    const created = await createReservation(
      db,
      {
        propertyId: ctx.propertyId,
        unitTypeId: room.unitTypeId,
        checkIn: room.checkIn,
        checkOut: room.checkOut,
        channel,
        status: "confirmed",
        guestId: guest.id,
        groupId,
        ratePlanId: room.ratePlanId,
        adults: room.adults,
        children: room.children,
        childrenAges: room.childrenAges,
        externalRef: code,
        otaCommissionPct: commission,
        roomRevenueCents: room.roomCents,
        extrasRevenueCents: room.extrasCents,
        totalCents: room.totalCents,
        paidCents: 0,
        currency,
        arrivalTime: base.arrival_time,
        specialRequests: base.special_requests,
        isDemo: ctx.isDemo,
      },
      ACTOR,
    );
    if (!created.ok) {
      if (created.error === "sin_lugar" || created.error === "unidad_ocupada") {
        results.push(
          await registerOverbooking(
            db,
            ctx,
            rev,
            revisionId,
            room,
            base,
            guest,
            channel,
            created.error,
            notices,
            null,
          ),
        );
        continue;
      }
      throw new Error(
        `No se pudo guardar la reserva de ${otaLabel}: ${created.error}`,
      );
    }
    const reservationId = created.value.reservationId;
    const { error: keyError } = await db
      .from("reservations")
      .update({ channex_booking_id: room.key })
      .eq("id", reservationId);
    if (keyError?.code === "23505") {
      // Otra corrida guardó esta misma habitación en paralelo: se deshace la de acá.
      await cancelReservation(
        db,
        reservationId,
        "Duplicada (revisión de Channex repetida)",
        ACTOR,
      );
      const { data: other } = await db
        .from("reservations")
        .select("id")
        .eq("channex_booking_id", room.key)
        .single();
      results.push({
        index: room.index,
        action: "duplicate",
        reservationId: other?.id ?? reservationId,
      });
      continue;
    }
    if (keyError) throw keyError;
    results.push({ index: room.index, action: "created", reservationId });
    await track(db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: guest.id,
      name: "ota_reservation_received",
      dedupKey: `ota_reservation_received:${room.key}`,
      source: "provider",
      channel,
      confidence: "verified",
      valueCents: room.totalCents,
      currency,
      properties: {
        reservation_id: reservationId,
        channex_booking_id: room.key,
        revision_id: revisionId,
        ota: otaLabel,
        ota_code: code,
        commission_pct: commission,
      },
    });
  }

  // Habitaciones que la OTA sacó en la modificación: se cancelan.
  for (const r of existing) {
    const stillThere = planned.some((p) => p.key === r.channex_booking_id);
    if (stillThere || !(ACTIVE as readonly string[]).includes(r.status))
      continue;
    if (!r.channex_booking_id || r.channex_booking_id.includes("~")) continue;
    await cancelReservation(
      db,
      r.id,
      `Habitación quitada en ${otaLabel}`,
      ACTOR,
    );
    results.push({ index: -1, action: "cancelled", reservationId: r.id });
  }

  const first = planned[0];
  const createdOrModified = results.filter(
    (r) => r.action === "created" || r.action === "modified",
  );
  if (createdOrModified.length > 0) {
    const verb =
      rev.status === "new" && results.some((r) => r.action === "created")
        ? "Entró una reserva"
        : "Se modificó la reserva";
    await notices.manager({
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: guest.id,
      kind: "channel",
      text: `${verb} de ${otaLabel} (${code}): ${guestName}, ${planned.length > 1 ? `${planned.length} unidades, ` : ""}del ${shortDate(first.checkIn)} al ${shortDate(first.checkOut)}, ${money(totalCents, currency)}.`,
    });
  }
  return { status: "processed", revisionStatus: rev.status, rooms: results };
}

async function updateAmounts(
  db: Db,
  reservationId: string,
  base: Record<string, unknown>,
) {
  // Lo cargado en la cuenta durante la estadía no lo conoce la OTA: se suma a lo que ella manda.
  const { data: row, error: readError } = await db
    .from("reservations")
    .select("folio_extras_cents")
    .eq("id", reservationId)
    .single();
  if (readError) throw readError;
  const local = Number(row.folio_extras_cents);
  const { error } = await db
    .from("reservations")
    .update({
      adults: base.adults as number,
      children: base.children as number,
      children_ages: base.children_ages as number[] | null,
      rate_plan_id: base.rate_plan_id as string | null,
      room_revenue_cents: base.room_revenue_cents as number,
      extras_revenue_cents: (base.extras_revenue_cents as number) + local,
      total_cents: (base.total_cents as number) + local,
      ota_commission_pct: base.ota_commission_pct as number,
      external_ref: base.external_ref as string,
    })
    .eq("id", reservationId);
  if (error) throw error;
}
