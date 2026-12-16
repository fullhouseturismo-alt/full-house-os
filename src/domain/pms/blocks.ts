// Bloqueos de unidades (mantenimiento, uso propio, bloqueo manual) desde el calendario. Antes de
// bloquear se revisa que la unidad esté libre y que el tipo no quede vendido de más por reservas
// sin unidad asignada. Cada cambio queda en audit_log y avisa a los canales.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { inventoryError, enqueueAriPush, type Actor } from "./inventory";
import { isIsoDate } from "./calendar";
import { addDays } from "@/domain/booking/stay";

import { BLOCK_SOURCES, type BlockSource } from "./block-kinds";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export {
  BLOCK_SOURCE_LABEL,
  BLOCK_SOURCES,
  type BlockSource,
} from "./block-kinds";

export type BlockError =
  | "fechas_invalidas"
  | "unidad_invalida"
  | "unidad_ocupada"
  | "sin_lugar"
  | "bloqueo_inexistente"
  | "bloqueo_externo"
  | "desconocido";

export const BLOCK_ERROR_TEXT: Record<BlockError, string> = {
  fechas_invalidas:
    "Revisá las fechas: el bloqueo tiene que terminar después de empezar.",
  unidad_invalida:
    "Esa unidad no existe, no está activa o no es de este alojamiento.",
  unidad_ocupada:
    "Esa unidad tiene una reserva o un bloqueo en esas fechas. Mové la reserva antes de bloquearla.",
  sin_lugar:
    "Hay reservas sin unidad asignada que necesitan esa unidad en esas fechas. Asignalas primero.",
  bloqueo_inexistente: "No encontré ese bloqueo.",
  bloqueo_externo:
    "Ese bloqueo viene de un calendario externo. Se saca desde el canal que lo creó.",
  desconocido: "No se pudo guardar. Probá de nuevo en un rato.",
};

export type BlockResult<T> =
  { ok: true; value: T } | { ok: false; error: BlockError; detail?: string };

export type NewBlock = {
  propertyId: string;
  unitId: string;
  /** Primera noche bloqueada. */
  startsOn: string;
  /** Día en que la unidad vuelve a estar disponible (no incluido). */
  endsOn: string;
  source?: BlockSource;
  reason?: string | null;
};

async function audit(
  db: Db,
  orgId: string,
  actor: Actor,
  action: string,
  blockId: string,
  diff: Record<string, unknown>,
) {
  await db.from("audit_log").insert({
    org_id: orgId,
    user_id: actor.userId ?? null,
    action,
    entity: "inventory_block",
    entity_id: blockId,
    diff: { ...diff, source: actor.source } as unknown as NonNullable<Json>,
  });
}

export async function createUnitBlock(
  raw: Db,
  b: NewBlock,
  actor: Actor,
): Promise<BlockResult<{ blockId: string }>> {
  const db = strictReads(raw);
  if (!isIsoDate(b.startsOn) || !isIsoDate(b.endsOn) || b.endsOn <= b.startsOn)
    return { ok: false, error: "fechas_invalidas" };

  const { data: unit } = await db
    .from("units")
    .select("id, org_id, property_id, unit_type_id, active")
    .eq("id", b.unitId)
    .maybeSingle();
  if (!unit || !unit.active || unit.property_id !== b.propertyId)
    return { ok: false, error: "unidad_invalida" };

  // Chequeo y alta en una sola transacción con el candado por tipo (block_unit en la base).
  const source = b.source ?? "maintenance";
  const reason = b.reason?.trim().slice(0, 300) || null;
  const { data: blockId, error } = await db.rpc("block_unit", {
    p_unit_id: unit.id,
    p_starts_on: b.startsOn,
    p_ends_on: b.endsOn,
    p_source: source,
    p_reason: reason ?? undefined,
  });
  if (error || !blockId) {
    const code = inventoryError(error);
    return {
      ok: false,
      error:
        code === "unidad_ocupada" ||
        code === "sin_lugar" ||
        code === "unidad_invalida" ||
        code === "fechas_invalidas"
          ? code
          : "desconocido",
      detail: error?.message,
    };
  }
  const row = { id: blockId };

  await audit(db, unit.org_id, actor, "block_created", row.id, {
    unit_id: unit.id,
    starts_on: b.startsOn,
    ends_on: b.endsOn,
    kind: source,
    reason,
  });
  await enqueueAriPush(
    db,
    unit.org_id,
    unit.property_id,
    [unit.unit_type_id],
    b.startsOn,
    // El fin del bloqueo es el día de salida: la última noche bloqueada es la anterior.
    addDays(b.endsOn, -1),
    { scope: "availability" },
  );
  return { ok: true, value: { blockId: row.id } };
}

/** Saca un bloqueo cargado a mano. Los que vienen de iCal o Pxsol se sacan en su origen. */
export async function removeUnitBlock(
  raw: Db,
  blockId: string,
  actor: Actor,
): Promise<BlockResult<null>> {
  const db = strictReads(raw);
  const { data: block } = await db
    .from("inventory_blocks")
    .select(
      "id, org_id, property_id, unit_type_id, unit_id, starts_on, ends_on, source, reason",
    )
    .eq("id", blockId)
    .maybeSingle();
  if (!block) return { ok: false, error: "bloqueo_inexistente" };
  if (!(BLOCK_SOURCES as readonly string[]).includes(block.source))
    return { ok: false, error: "bloqueo_externo" };
  const { error } = await db
    .from("inventory_blocks")
    .delete()
    .eq("id", blockId);
  if (error) return { ok: false, error: "desconocido", detail: error.message };
  await audit(db, block.org_id, actor, "block_removed", block.id, {
    unit_id: block.unit_id,
    starts_on: block.starts_on,
    ends_on: block.ends_on,
    kind: block.source,
    reason: block.reason,
  });
  await enqueueAriPush(
    db,
    block.org_id,
    block.property_id,
    [block.unit_type_id],
    block.starts_on,
    addDays(block.ends_on, -1),
    { scope: "availability" },
  );
  return { ok: true, value: null };
}
