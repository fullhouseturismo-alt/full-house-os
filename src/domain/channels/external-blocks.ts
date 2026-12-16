// Bloqueos que vienen de afuera (calendarios iCal y lectura de Pxsol): reflejan noches que ya se
// vendieron en otra plataforma, así que NO pasan por el candado ni pueden fallar por él. Este
// módulo compara lo que llega con lo guardado (alta, cambio de fechas, baja de lo que ya no está),
// escribe los bloqueos, avisa a los canales y, si una noche que llega ya la vendimos acá, NO borra
// nada: crea la alerta de overbooking (tarea urgente, alerta, evento y aviso al encargado).
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import { addDays } from "@/domain/booking/stay";
import { enqueueAriPush } from "@/domain/pms/inventory";
import type { Database } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export type ExternalSource = "ical" | "pxsol";

/** Bloqueo como llega de afuera, ya ubicado en un tipo (y si se sabe, en una unidad). */
export type IncomingBlock = {
  uid: string;
  unitTypeId: string;
  unitId: string | null;
  /** Primera noche ocupada (YYYY-MM-DD). */
  startsOn: string;
  /** Día de salida, no incluido. */
  endsOn: string;
};

/** Bloqueo guardado (lo mínimo para comparar). */
export type StoredBlock = {
  id: string;
  external_uid: string | null;
  unit_type_id: string;
  unit_id: string | null;
  starts_on: string;
  ends_on: string;
};

export type BlockDiff = {
  toInsert: IncomingBlock[];
  toUpdate: { id: string; before: StoredBlock; block: IncomingBlock }[];
  toDelete: StoredBlock[];
  unchanged: number;
};

/**
 * Compara lo guardado con lo que llegó. Puro: no toca la base.
 * - UID nuevo: alta. UID con otras fechas, tipo o unidad: cambio. UID que no vino: baja.
 * - Dos guardados con el mismo UID (por una carrera vieja): se queda el primero y se borra el resto.
 */
export function diffBlocks(
  stored: StoredBlock[],
  incoming: IncomingBlock[],
): BlockDiff {
  const byUid = new Map<string, StoredBlock>();
  const toDelete: StoredBlock[] = [];
  for (const s of stored) {
    const key = s.external_uid ?? "";
    if (!key || byUid.has(key)) toDelete.push(s);
    else byUid.set(key, s);
  }
  const seen = new Set<string>();
  const toInsert: IncomingBlock[] = [];
  const toUpdate: BlockDiff["toUpdate"] = [];
  let unchanged = 0;
  for (const b of incoming) {
    if (seen.has(b.uid)) continue;
    seen.add(b.uid);
    const s = byUid.get(b.uid);
    if (!s) toInsert.push(b);
    else if (
      s.starts_on !== b.startsOn ||
      s.ends_on !== b.endsOn ||
      s.unit_type_id !== b.unitTypeId ||
      (s.unit_id ?? null) !== (b.unitId ?? null)
    )
      toUpdate.push({ id: s.id, before: s, block: b });
    else unchanged++;
  }
  for (const [uid, s] of byUid) if (!seen.has(uid)) toDelete.push(s);
  return { toInsert, toUpdate, toDelete, unchanged };
}

/** Rango de fechas por tipo de unidad que cambió, para pedir a los canales una sola vez por tipo. */
export function changedRanges(
  diff: BlockDiff,
): Map<string, { from: string; to: string }> {
  const out = new Map<string, { from: string; to: string }>();
  // El fin de un bloqueo es el día de salida: a los canales va hasta la última noche bloqueada.
  const add = (type: string, from: string, endsOn: string) => {
    const to = addDays(endsOn, -1);
    const cur = out.get(type);
    out.set(type, {
      from: cur && cur.from < from ? cur.from : from,
      to: cur && cur.to > to ? cur.to : to,
    });
  };
  for (const b of diff.toInsert) add(b.unitTypeId, b.startsOn, b.endsOn);
  for (const u of diff.toUpdate) {
    add(u.block.unitTypeId, u.block.startsOn, u.block.endsOn);
    add(u.before.unit_type_id, u.before.starts_on, u.before.ends_on);
  }
  for (const d of diff.toDelete) add(d.unit_type_id, d.starts_on, d.ends_on);
  return out;
}

/** Aviso al encargado (se inyecta: el dominio no llama APIs). */
export type OverbookingNotices = {
  manager: (n: {
    orgId: string;
    propertyId: string;
    text: string;
  }) => Promise<void>;
};

export type ExternalScope = {
  orgId: string;
  propertyId: string;
  source: ExternalSource;
  /** Solo iCal: el calendario de donde salen los bloqueos. */
  feedId: string | null;
  /** Para los textos: "el calendario de airbnb.com" o "Pxsol". */
  originLabel: string;
  /** Motivo que queda en el bloqueo (sin datos personales). */
  reason: string;
  /** Hoy en la zona del alojamiento: lo que terminó antes no se toca. */
  today: string;
};

export type SyncSummary = {
  inserted: number;
  updated: number;
  deleted: number;
  unchanged: number;
  clashes: number;
};

type Clash = {
  block: IncomingBlock;
  reservationId: string | null;
  unitId: string | null;
  /** No se pudo leer si choca: lo mira una persona. */
  unchecked?: boolean;
};

function ddmm(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

async function loadStored(
  db: Db,
  scope: ExternalScope,
): Promise<StoredBlock[]> {
  let q = db
    .from("inventory_blocks")
    .select("id, external_uid, unit_type_id, unit_id, starts_on, ends_on")
    .eq("property_id", scope.propertyId)
    .eq("source", scope.source)
    .gt("ends_on", scope.today);
  q = scope.feedId ? q.eq("feed_id", scope.feedId) : q.is("feed_id", null);
  const { data, error } = await q;
  if (error)
    throw new Error(`No se pudieron leer los bloqueos: ${error.message}`);
  return data ?? [];
}

function row(scope: ExternalScope, b: IncomingBlock) {
  return {
    org_id: scope.orgId,
    property_id: scope.propertyId,
    unit_type_id: b.unitTypeId,
    unit_id: b.unitId,
    starts_on: b.startsOn,
    ends_on: b.endsOn,
    source: scope.source,
    reason: scope.reason,
    external_uid: b.uid,
    feed_id: scope.feedId,
  };
}

/** Inserta en lote; si otra corrida ya insertó alguno (índice único), sigue de a uno. */
async function insertBlocks(
  db: Db,
  scope: ExternalScope,
  blocks: IncomingBlock[],
) {
  if (blocks.length === 0) return 0;
  const { error } = await db
    .from("inventory_blocks")
    .insert(blocks.map((b) => row(scope, b)));
  if (!error) return blocks.length;
  if (error.code !== "23505")
    throw new Error(`No se pudieron guardar los bloqueos: ${error.message}`);
  let n = 0;
  for (const b of blocks) {
    const { error: e } = await db
      .from("inventory_blocks")
      .insert(row(scope, b));
    if (!e) n++;
    else if (e.code !== "23505")
      throw new Error(`No se pudo guardar un bloqueo: ${e.message}`);
  }
  return n;
}

/** Reservas propias activas que chocan con el bloqueo, o el tipo vendido de más. */
async function findClashes(raw: Db, b: IncomingBlock): Promise<Clash[]> {
  const db = strictReads(raw);
  const out: Clash[] = [];
  if (b.unitId) {
    const { data } = await db
      .from("reservation_units")
      .select("reservation_id, unit_id")
      .eq("unit_id", b.unitId)
      .eq("active", true)
      .overlaps("stay", `[${b.startsOn},${b.endsOn})`);
    for (const r of data ?? [])
      out.push({
        block: b,
        reservationId: r.reservation_id,
        unitId: r.unit_id,
      });
  }
  if (out.length > 0) return out;
  // Sin choque directo con la unidad: ¿el tipo quedó con menos de cero lugares alguna noche?
  const { data: free } = await db.rpc("inventory_free", {
    p_unit_type_id: b.unitTypeId,
    p_check_in: b.startsOn,
    p_check_out: b.endsOn,
  });
  // Los lugares guardados para pagar en la web no son ventas: si esa persona paga, decide el candado.
  const { count: held } =
    typeof free === "number" && free < 0
      ? await db
          .from("inventory_blocks")
          .select("id", { count: "exact", head: true })
          .eq("unit_type_id", b.unitTypeId)
          .eq("source", "web_hold")
          .gt("expires_at", new Date().toISOString())
          .lt("starts_on", b.endsOn)
          .gt("ends_on", b.startsOn)
      : { count: 0 };
  if (typeof free === "number" && free + (held ?? 0) < 0) {
    const { data: rs } = await db
      .from("reservations")
      .select("id")
      .eq("unit_type_id", b.unitTypeId)
      .in("status", ["tentative", "confirmed", "checked_in"])
      .lt("check_in", b.endsOn)
      .gt("check_out", b.startsOn)
      .order("created_at", { ascending: false })
      .limit(1);
    out.push({
      block: b,
      reservationId: rs?.[0]?.id ?? null,
      unitId: b.unitId,
    });
  }
  return out;
}

async function raiseClash(
  db: Db,
  scope: ExternalScope,
  c: Clash,
  notices: OverbookingNotices,
): Promise<boolean> {
  const ref =
    `${scope.source}:${scope.feedId ?? scope.propertyId}:${c.block.uid}:${c.block.startsOn}:${c.block.endsOn}:${c.unchecked ? "sin-revisar" : (c.reservationId ?? "tipo")}`.slice(
      0,
      500,
    );
  // Una alerta por choque: la corrida siguiente (en 15 minutos) no repite el aviso.
  const { data: existing } = await db
    .from("tasks")
    .select("id")
    .eq("property_id", scope.propertyId)
    .eq("type", "overbooking")
    .eq("source_ref", ref)
    .limit(1);
  if (existing && existing.length > 0) return false;

  const [{ data: unit }, { data: type }] = await Promise.all([
    c.unitId
      ? db.from("units").select("name").eq("id", c.unitId).maybeSingle()
      : Promise.resolve({ data: null }),
    db
      .from("unit_types")
      .select("name")
      .eq("id", c.block.unitTypeId)
      .maybeSingle(),
  ]);
  const where = unit?.name ?? type?.name ?? "una unidad";
  const stay = `${ddmm(c.block.startsOn)} al ${ddmm(c.block.endsOn)}`;
  const { data: task } = await db
    .from("tasks")
    .insert({
      org_id: scope.orgId,
      property_id: scope.propertyId,
      type: "overbooking",
      priority: "urgent",
      origin: "system",
      unit_id: c.unitId,
      reservation_id: c.reservationId,
      source_ref: ref,
      title: c.unchecked
        ? `Revisar si hay doble venta en ${where} (${stay})`
        : `Posible doble venta en ${where} (${stay})`,
      details: c.unchecked
        ? `${scope.originLabel} marca ocupadas esas noches y no se pudo revisar si ya estaban vendidas acá. Miralas en el calendario.`
        : `${scope.originLabel} marca ocupadas noches que ya están vendidas acá. No se borró nada. Confirmá con la otra plataforma: si es la misma reserva cargada dos veces, resolvé la alerta; si no, reubicá a uno de los huéspedes.`,
      due_at: new Date(Date.now() + 30 * 60_000).toISOString(),
    })
    .select("id")
    .single();
  if (c.unchecked) {
    await notices.manager({
      orgId: scope.orgId,
      propertyId: scope.propertyId,
      text: `${scope.originLabel} ocupa ${where} del ${stay} y no se pudo revisar si esas noches ya estaban vendidas. Miralas en el calendario.`,
    });
    return true;
  }
  await db.from("overbooking_alerts").insert({
    org_id: scope.orgId,
    property_id: scope.propertyId,
    reservation_id: c.reservationId,
    notes:
      `${scope.originLabel}: evento ${c.block.uid} del ${c.block.startsOn} al ${c.block.endsOn} choca con ${c.reservationId ? `la reserva ${c.reservationId}` : "el cupo del tipo de unidad"}.`.slice(
        0,
        1000,
      ),
  });
  await track(db, {
    orgId: scope.orgId,
    propertyId: scope.propertyId,
    name: "overbooking_alert",
    dedupKey: `overbooking:${ref}`,
    source: "system",
    confidence: "verified",
    properties: {
      origin: scope.source,
      feed_id: scope.feedId ?? undefined,
      external_uid: c.block.uid,
      reservation_id: c.reservationId ?? undefined,
      unit_type_id: c.block.unitTypeId,
      unit_id: c.unitId ?? undefined,
      starts_on: c.block.startsOn,
      ends_on: c.block.endsOn,
      task_id: task?.id,
    },
  });
  await notices.manager({
    orgId: scope.orgId,
    propertyId: scope.propertyId,
    text: `URGENTE: ${scope.originLabel} ocupa ${where} del ${stay}, pero esas noches ya están vendidas acá. Revisá la tarea en el panel y reubicá si hace falta.`,
  });
  return true;
}

/** Aplica lo que llegó de afuera: altas, cambios, bajas, alertas de choque y aviso a los canales. */
export async function applyExternalBlocks(
  db: Db,
  scope: ExternalScope,
  incoming: IncomingBlock[],
  notices: OverbookingNotices,
): Promise<SyncSummary> {
  const stored = await loadStored(db, scope);
  const diff = diffBlocks(stored, incoming);

  if (diff.toDelete.length > 0) {
    const { error } = await db
      .from("inventory_blocks")
      .delete()
      .in(
        "id",
        diff.toDelete.map((d) => d.id),
      );
    if (error)
      throw new Error(
        `No se pudieron borrar bloqueos viejos: ${error.message}`,
      );
  }
  for (const u of diff.toUpdate) {
    const { error } = await db
      .from("inventory_blocks")
      .update({
        unit_type_id: u.block.unitTypeId,
        unit_id: u.block.unitId,
        starts_on: u.block.startsOn,
        ends_on: u.block.endsOn,
        reason: scope.reason,
      })
      .eq("id", u.id);
    if (error)
      throw new Error(`No se pudo actualizar un bloqueo: ${error.message}`);
  }
  const inserted = await insertBlocks(db, scope, diff.toInsert);

  // Choques: solo con lo que entró o cambió (lo que ya estaba se revisó cuando llegó, y desde
  // entonces el candado no deja vender esas noches).
  let clashes = 0;
  for (const b of [...diff.toInsert, ...diff.toUpdate.map((u) => u.block)]) {
    // Si no se pudo revisar, no se da por bueno: queda una tarea para mirarlo a mano.
    const found = await findClashes(db, b).catch((): Clash[] => [
      { block: b, reservationId: null, unitId: b.unitId, unchecked: true },
    ]);
    for (const c of found) {
      if (await raiseClash(db, scope, c, notices)) clashes++;
    }
  }

  for (const [type, r] of changedRanges(diff))
    await enqueueAriPush(
      db,
      scope.orgId,
      scope.propertyId,
      [type],
      r.from,
      r.to,
      { scope: "availability" },
    );

  return {
    inserted,
    updated: diff.toUpdate.length,
    deleted: diff.toDelete.length,
    unchanged: diff.unchanged,
    clashes,
  };
}
