// Mantenimiento: tareas con prioridad que, si hace falta, bloquean la unidad en el calendario. Al
// resolverlas la unidad se libera y queda sucia para que pase limpieza.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { BLOCK_ERROR_TEXT, createUnitBlock, removeUnitBlock } from "./blocks";

type Db = SupabaseClient<Database>;
type Outcome = { ok: true } | { ok: false; message: string };

export const PRIORITY_KEYS = ["urgent", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITY_KEYS)[number];

/** Tiempo objetivo de un arreglo según su prioridad. */
const DUE_HOURS: Record<Priority, number> = {
  urgent: 2,
  high: 24,
  normal: 72,
  low: 168,
};

export type NewMaintenance = {
  orgId: string;
  propertyId: string;
  unitId: string | null;
  title: string;
  details: string;
  priority: Priority;
  block: { startsOn: string; endsOn: string } | null;
  today: string;
  userId: string;
};

export async function createMaintenance(
  db: Db,
  t: NewMaintenance,
): Promise<Outcome> {
  const actor = { userId: t.userId, source: "panel" as const };
  let blockId: string | null = null;
  if (t.block && t.unitId) {
    const b = await createUnitBlock(
      db,
      {
        propertyId: t.propertyId,
        unitId: t.unitId,
        ...t.block,
        source: "maintenance",
        reason: t.title,
      },
      actor,
    );
    if (!b.ok) return { ok: false, message: BLOCK_ERROR_TEXT[b.error] };
    blockId = b.value.blockId;
  }
  const { error } = await db.from("tasks").insert({
    org_id: t.orgId,
    property_id: t.propertyId,
    type: "maintenance",
    unit_id: t.unitId,
    title: t.title,
    details: t.details || null,
    priority: t.priority,
    origin: "staff",
    due_at: new Date(
      Date.now() + DUE_HOURS[t.priority] * 3_600_000,
    ).toISOString(),
    source_ref: blockId ? `block:${blockId}` : null,
  });
  if (error) {
    // Sin la tarea, el bloqueo quedaría huérfano en el calendario.
    if (blockId) await removeUnitBlock(db, blockId, actor);
    console.error("[mantenimiento]", error.message);
    return {
      ok: false,
      message: "No se pudo guardar la tarea. Probá de nuevo.",
    };
  }
  if (t.unitId && t.block && t.block.startsOn <= t.today)
    await db.rpc("set_unit_housekeeping", {
      p_unit_id: t.unitId,
      p_status: "out_of_service",
      p_user: t.userId,
      p_notes: t.title,
    });
  return { ok: true };
}

export async function resolveMaintenance(
  db: Db,
  taskId: string,
  propertyId: string,
  userId: string,
): Promise<Outcome> {
  const { data: t } = await db
    .from("tasks")
    .select("id, unit_id, source_ref, status")
    .eq("id", taskId)
    .eq("property_id", propertyId)
    .eq("type", "maintenance")
    .maybeSingle();
  if (!t) return { ok: false, message: "No encontré esa tarea." };
  if (t.status === "done") return { ok: true };
  if (t.source_ref?.startsWith("block:")) {
    // El bloqueo tiene que ser de este alojamiento, diga lo que diga la tarea.
    const { data: block } = await db
      .from("inventory_blocks")
      .select("id")
      .eq("id", t.source_ref.slice(6))
      .eq("property_id", propertyId)
      .maybeSingle();
    const r =
      block &&
      (await removeUnitBlock(db, block.id, { userId, source: "panel" }));
    if (r && !r.ok && r.error !== "bloqueo_inexistente")
      return { ok: false, message: BLOCK_ERROR_TEXT[r.error] };
  }
  const { error } = await db
    .from("tasks")
    .update({ status: "done", completed_at: new Date().toISOString() })
    .eq("id", t.id);
  if (error)
    return { ok: false, message: "No se pudo guardar. Probá de nuevo." };
  if (t.unit_id) {
    const { data: u } = await db
      .from("units")
      .select("housekeeping_status")
      .eq("id", t.unit_id)
      .eq("property_id", propertyId)
      .maybeSingle();
    if (u?.housekeeping_status === "out_of_service")
      await db.rpc("set_unit_housekeeping", {
        p_unit_id: t.unit_id,
        p_status: "dirty",
        p_user: userId,
        p_notes: "Terminó el arreglo",
      });
  }
  return { ok: true };
}
