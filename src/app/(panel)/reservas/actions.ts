"use server";
// Acciones de reservas desde el panel (alta manual, grupos, mover, cancelar, no-show, cotizar).
// Primero se chequea con la sesión del usuario (RLS) que la reserva o el alojamiento sean suyos y
// que tenga permiso; recién ahí se escribe con la clave secreta a través de src/domain/pms/.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { loadStayData } from "@/domain/booking/load";
import { createGroupReservations } from "@/domain/pms/groups";
import { findOrCreateGuest } from "@/domain/pms/guests";
import {
  cancelReservation,
  confirmReservation,
  createReservation,
  INVENTORY_ERROR_TEXT,
  markNoShow,
  moveReservation,
} from "@/domain/pms/inventory";
import { proposeStay, type Proposal } from "@/domain/pms/proposal";
import { getPanelContext } from "@/lib/auth";
import { canSell } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export type ActionResult<T = null> =
  { ok: true; value: T } | { ok: false; message: string };

const NO_PERMISSION =
  "No tenés permiso para cambiar reservas de este alojamiento.";
const date = z.iso.date();
const channels = [
  "direct_whatsapp",
  "direct_web",
  "direct_phone",
  "direct_instagram",
  "direct_email",
  "booking",
  "airbnb",
  "expedia",
  "despegar",
  "google",
  "agoda",
  "hostelworld",
  "agency",
  "walk_in",
  "other",
] as const;

function revalidateAll(id?: string) {
  revalidatePath("/reservas");
  revalidatePath("/calendario");
  if (id) revalidatePath(`/reservas/${id}`);
}

/** Reserva visible para el usuario (RLS) y con permiso de venta. */
async function accessReservation(reservationId: string) {
  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data } = await supabase
    .from("reservations")
    .select("id, org_id, property_id")
    .eq("id", reservationId)
    .maybeSingle();
  if (!data || !canSell(ctx, data.org_id)) return null;
  return { ctx, reservation: data, supabase };
}

/** Alojamiento elegido, con permiso de venta. */
async function accessProperty(propertyId: string) {
  const ctx = await getPanelContext();
  const property = ctx.properties.find((p) => p.id === propertyId);
  if (!property || !canSell(ctx, property.orgId)) return null;
  return { ctx, property, supabase: await createClient() };
}

// ------------------------------------------------------------------ mover

const MoveInput = z.object({
  reservationId: z.uuid(),
  checkIn: date,
  checkOut: date,
  /** Unidad pedida. null: cualquiera libre del tipo. */
  unitId: z.uuid().nullable(),
  unitTypeId: z.uuid().nullish(),
});

export async function moveReservationAction(
  input: z.input<typeof MoveInput>,
): Promise<ActionResult> {
  const parsed = MoveInput.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Revisá las fechas." };
  const m = parsed.data;
  if (m.checkOut <= m.checkIn)
    return { ok: false, message: INVENTORY_ERROR_TEXT.fechas_invalidas };
  const access = await accessReservation(m.reservationId);
  if (!access) return { ok: false, message: NO_PERMISSION };
  const r = await moveReservation(
    createServiceClient(),
    {
      reservationId: m.reservationId,
      checkIn: m.checkIn,
      checkOut: m.checkOut,
      unitId: m.unitId,
      unitTypeId: m.unitId ? null : (m.unitTypeId ?? null),
    },
    { userId: access.ctx.user.id, source: "panel" },
  );
  if (!r.ok) return { ok: false, message: INVENTORY_ERROR_TEXT[r.error] };
  revalidateAll(m.reservationId);
  return { ok: true, value: null };
}

// ------------------------------------------------------------------ estados

export async function cancelReservationAction(input: {
  reservationId: string;
  reason: string;
}): Promise<ActionResult> {
  const id = z.uuid().safeParse(input.reservationId);
  const reason = input.reason.trim().slice(0, 300);
  if (!id.success) return { ok: false, message: "Reserva inválida." };
  if (reason.length < 3)
    return { ok: false, message: "Escribí el motivo de la cancelación." };
  const access = await accessReservation(id.data);
  if (!access) return { ok: false, message: NO_PERMISSION };
  const r = await cancelReservation(createServiceClient(), id.data, reason, {
    userId: access.ctx.user.id,
    source: "panel",
  });
  if (!r.ok) return { ok: false, message: INVENTORY_ERROR_TEXT[r.error] };
  revalidateAll(id.data);
  return { ok: true, value: null };
}

export async function markNoShowAction(
  reservationId: string,
): Promise<ActionResult> {
  const id = z.uuid().safeParse(reservationId);
  if (!id.success) return { ok: false, message: "Reserva inválida." };
  const access = await accessReservation(id.data);
  if (!access) return { ok: false, message: NO_PERMISSION };
  const r = await markNoShow(createServiceClient(), id.data, {
    userId: access.ctx.user.id,
    source: "panel",
  });
  if (!r.ok) return { ok: false, message: INVENTORY_ERROR_TEXT[r.error] };
  revalidateAll(id.data);
  return { ok: true, value: null };
}

export async function confirmReservationAction(
  reservationId: string,
): Promise<ActionResult> {
  const id = z.uuid().safeParse(reservationId);
  if (!id.success) return { ok: false, message: "Reserva inválida." };
  const access = await accessReservation(id.data);
  if (!access) return { ok: false, message: NO_PERMISSION };
  const r = await confirmReservation(createServiceClient(), id.data, {
    userId: access.ctx.user.id,
    source: "panel",
  });
  if (!r.ok) return { ok: false, message: INVENTORY_ERROR_TEXT[r.error] };
  revalidateAll(id.data);
  return { ok: true, value: null };
}

// ------------------------------------------------------------------ cotizar

const QuoteInput = z.object({
  propertyId: z.uuid(),
  unitTypeId: z.uuid(),
  ratePlanId: z.uuid().nullable(),
  checkIn: date,
  checkOut: date,
  adults: z.number().int().min(1).max(30),
  children: z.number().int().min(0).max(20),
  childrenAges: z.array(z.number().int().min(0).max(17)).max(20),
});

export async function quoteStayAction(
  input: z.input<typeof QuoteInput>,
): Promise<ActionResult<Proposal>> {
  const parsed = QuoteInput.safeParse(input);
  if (!parsed.success)
    return { ok: false, message: "Completá fechas y personas para cotizar." };
  const q = parsed.data;
  if (q.checkOut <= q.checkIn)
    return { ok: false, message: INVENTORY_ERROR_TEXT.fechas_invalidas };
  const access = await accessProperty(q.propertyId);
  if (!access) return { ok: false, message: NO_PERMISSION };
  try {
    const data = await loadStayData(
      access.supabase,
      q.propertyId,
      q.checkIn,
      q.checkOut,
    );
    const proposal = proposeStay(
      data,
      {
        checkIn: q.checkIn,
        checkOut: q.checkOut,
        adults: q.adults,
        children: q.children,
        childrenAges: q.childrenAges,
      },
      q.unitTypeId,
      q.ratePlanId,
    );
    if (!proposal)
      return {
        ok: false,
        message: "Ese tipo de unidad no es de este alojamiento.",
      };
    return { ok: true, value: proposal };
  } catch {
    return {
      ok: false,
      message: "No se pudo cotizar ahora. Podés cargar el precio a mano.",
    };
  }
}

// ------------------------------------------------------------------ huéspedes

export type GuestMatch = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
};

export async function searchGuestsAction(
  propertyId: string,
  term: string,
): Promise<GuestMatch[]> {
  const q = term
    .trim()
    .replace(/[%_,()]/g, " ")
    .slice(0, 60);
  if (q.length < 2) return [];
  const access = await accessProperty(propertyId);
  if (!access) return [];
  const { data } = await access.supabase
    .from("guests")
    .select("id, display_name, phone_e164, email")
    .eq("org_id", access.property.orgId)
    .is("merged_into", null)
    .or(
      `display_name.ilike.%${q}%,email.ilike.%${q}%,phone_e164.ilike.%${q.replace(/\D/g, "") || q}%`,
    )
    .order("last_seen_at", { ascending: false })
    .limit(8);
  return (data ?? []).map((g) => ({
    id: g.id,
    name: g.display_name ?? "Sin nombre",
    phone: g.phone_e164,
    email: g.email,
  }));
}

const GuestChoice = z.union([
  z.object({ kind: z.literal("existing"), guestId: z.uuid() }),
  z.object({
    kind: z.literal("new"),
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(40).optional(),
    email: z.union([z.email(), z.literal("")]).optional(),
  }),
]);

async function guestFor(
  orgId: string,
  choice: z.infer<typeof GuestChoice>,
  isDemo: boolean,
): Promise<string> {
  const db = createServiceClient();
  if (choice.kind === "existing") {
    const { data } = await db
      .from("guests")
      .select("id")
      .eq("id", choice.guestId)
      .eq("org_id", orgId)
      .maybeSingle();
    if (!data) throw new Error("guest_not_found");
    return data.id;
  }
  const r = await findOrCreateGuest(db, orgId, {
    name: choice.name,
    phone: choice.phone || null,
    email: choice.email || null,
    isDemo,
  });
  return r.guestId;
}

// ------------------------------------------------------------------ alta manual

const NewInput = z.object({
  propertyId: z.uuid(),
  guest: GuestChoice,
  unitTypeId: z.uuid(),
  unitId: z.uuid().nullable(),
  ratePlanId: z.uuid().nullable(),
  checkIn: date,
  checkOut: date,
  adults: z.number().int().min(1).max(30),
  children: z.number().int().min(0).max(20),
  childrenAges: z.array(z.number().int().min(0).max(17)).max(20),
  channel: z.enum(channels),
  otaCommissionPct: z.number().min(0).max(50),
  status: z.enum(["tentative", "confirmed"]),
  totalCents: z.number().int().min(0).max(100_000_000_000),
  paidCents: z.number().int().min(0).max(100_000_000_000),
  externalRef: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export async function createReservationAction(
  input: z.input<typeof NewInput>,
): Promise<ActionResult<{ reservationId: string }>> {
  const parsed = NewInput.safeParse(input);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    const msg: Record<string, string> = {
      guest:
        "Elegí un huésped o escribí su nombre (y si podés, teléfono o email válidos).",
      checkIn: "Revisá la fecha de llegada.",
      checkOut: "Revisá la fecha de salida.",
      unitTypeId: "Elegí el tipo de unidad.",
      totalCents: "Revisá el total.",
      paidCents: "Revisá lo pagado.",
      childrenAges: "Cargá la edad de cada chico.",
    };
    return {
      ok: false,
      message: msg[String(field)] ?? "Revisá los datos de la reserva.",
    };
  }
  const n = parsed.data;
  if (n.checkOut <= n.checkIn)
    return { ok: false, message: INVENTORY_ERROR_TEXT.fechas_invalidas };
  if (n.paidCents > n.totalCents)
    return { ok: false, message: "Lo pagado no puede ser más que el total." };
  if (n.children !== n.childrenAges.length)
    return { ok: false, message: "Cargá la edad de cada chico." };
  const access = await accessProperty(n.propertyId);
  if (!access) return { ok: false, message: NO_PERMISSION };
  const { property, ctx } = access;

  let guestId: string;
  try {
    guestId = await guestFor(property.orgId, n.guest, property.isDemo);
  } catch {
    return {
      ok: false,
      message: "No se pudo guardar el huésped. Revisá el teléfono y el email.",
    };
  }
  const isOta = !n.channel.startsWith("direct_") && n.channel !== "walk_in";
  const r = await createReservation(
    createServiceClient(),
    {
      propertyId: property.id,
      unitTypeId: n.unitTypeId,
      unitId: n.unitId,
      checkIn: n.checkIn,
      checkOut: n.checkOut,
      channel: n.channel,
      status: n.status,
      guestId,
      ratePlanId: n.ratePlanId,
      adults: n.adults,
      children: n.children,
      childrenAges: n.childrenAges.length ? n.childrenAges : null,
      otaCommissionPct: isOta ? n.otaCommissionPct : 0,
      totalCents: n.totalCents,
      paidCents: n.paidCents,
      currency: property.currency,
      externalRef: n.externalRef || null,
      specialRequests: n.notes || null,
      isDemo: property.isDemo,
    },
    { userId: ctx.user.id, source: "panel" },
  );
  if (!r.ok) return { ok: false, message: INVENTORY_ERROR_TEXT[r.error] };
  revalidateAll();
  return { ok: true, value: r.value };
}

// ------------------------------------------------------------------ grupos

const GroupInput = z.object({
  propertyId: z.uuid(),
  name: z.string().trim().min(2).max(120),
  guest: GuestChoice,
  ratePlanId: z.uuid().nullable(),
  checkIn: date,
  checkOut: date,
  channel: z.enum(channels),
  status: z.enum(["tentative", "confirmed"]),
  notes: z.string().trim().max(1000).optional(),
  items: z
    .array(
      z.object({
        unitTypeId: z.uuid(),
        unitId: z.uuid().nullable(),
        adults: z.number().int().min(1).max(30),
        children: z.number().int().min(0).max(20),
        totalCents: z.number().int().min(0).max(100_000_000_000),
      }),
    )
    .min(2)
    .max(30),
});

export type GroupResult = {
  groupId: string;
  created: { index: number; reservationId: string }[];
  failed: { index: number; message: string }[];
};

export async function createGroupAction(
  input: z.input<typeof GroupInput>,
): Promise<ActionResult<GroupResult>> {
  const parsed = GroupInput.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0]);
    if (field === "items")
      return { ok: false, message: "Un grupo lleva al menos dos unidades." };
    if (field === "name")
      return { ok: false, message: "Ponele un nombre al grupo." };
    if (field === "guest")
      return { ok: false, message: "Elegí quién es el contacto del grupo." };
    return { ok: false, message: "Revisá los datos del grupo." };
  }
  const g = parsed.data;
  if (g.checkOut <= g.checkIn)
    return { ok: false, message: INVENTORY_ERROR_TEXT.fechas_invalidas };
  const access = await accessProperty(g.propertyId);
  if (!access) return { ok: false, message: NO_PERMISSION };
  const { property, ctx } = access;
  let guestId: string;
  try {
    guestId = await guestFor(property.orgId, g.guest, property.isDemo);
  } catch {
    return { ok: false, message: "No se pudo guardar el contacto del grupo." };
  }
  try {
    const out = await createGroupReservations(
      createServiceClient(),
      {
        orgId: property.orgId,
        propertyId: property.id,
        name: g.name,
        contactGuestId: guestId,
        notes: g.notes,
        items: g.items.map((it) => ({
          unitTypeId: it.unitTypeId,
          unitId: it.unitId,
          checkIn: g.checkIn,
          checkOut: g.checkOut,
          channel: g.channel,
          status: g.status,
          guestId,
          ratePlanId: g.ratePlanId,
          adults: it.adults,
          children: it.children,
          totalCents: it.totalCents,
          currency: property.currency,
          specialRequests: g.notes || null,
          isDemo: property.isDemo,
        })),
      },
      { userId: ctx.user.id, source: "panel" },
    );
    revalidateAll();
    return {
      ok: true,
      value: {
        groupId: out.groupId,
        created: out.created,
        failed: out.failed.map((f) => ({
          index: f.index,
          message: INVENTORY_ERROR_TEXT[f.error],
        })),
      },
    };
  } catch {
    return { ok: false, message: "No se pudo crear el grupo. Probá de nuevo." };
  }
}
