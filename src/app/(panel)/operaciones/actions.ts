"use server";
// Estado de las unidades y tareas de mantenimiento.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { completeTask } from "@/domain/concierge/tasks";
import { DESK_ERROR_TEXT } from "@/domain/pms/errors";
import {
  createMaintenance,
  PRIORITY_KEYS,
  resolveMaintenance,
} from "@/domain/pms/maintenance";
import type { FormResult } from "@/lib/desk";
import { getOps } from "@/lib/ops";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });
const NO = "No tenés permiso para hacer eso en este alojamiento.";

function refresh() {
  revalidatePath("/operaciones");
  revalidatePath("/recepcion");
  revalidatePath("/calendario");
}

const UnitStatusInput = z.object({
  propertyId: z.uuid(),
  unitId: z.uuid(),
  status: z.enum(["dirty", "clean", "inspected"]),
});

export async function unitStatusAction(fd: FormData): Promise<FormResult> {
  const p = UnitStatusInput.safeParse(Object.fromEntries(fd));
  const ops = p.success ? await getOps(p.data.propertyId) : null;
  if (!p.success || !ops?.clean) return no(NO);
  const db = createServiceClient();
  const { data: u } = await db
    .from("units")
    .select("id, housekeeping_status")
    .eq("id", p.data.unitId)
    .eq("property_id", ops.propertyId)
    .maybeSingle();
  if (!u) return no(DESK_ERROR_TEXT.unidad_invalida);
  if (u.housekeeping_status === "out_of_service")
    return no(
      "Esa unidad está en arreglo. Primero hay que cerrar la tarea de mantenimiento.",
    );
  const { error } = await db.rpc("set_unit_housekeeping", {
    p_unit_id: u.id,
    p_status: p.data.status,
    p_user: ops.userId,
  });
  if (error) return no(DESK_ERROR_TEXT.desconocido);
  refresh();
  return { ok: true };
}

const NewTask = z.object({
  propertyId: z.uuid(),
  unitId: z.union([z.uuid(), z.literal("")]),
  title: z.string().trim().min(1).max(120),
  details: z.string().trim().max(1000),
  priority: z.enum(PRIORITY_KEYS),
  block: z.literal("on").optional(),
  from: z.iso.date(),
  to: z.iso.date(),
});

export async function newMaintenanceAction(fd: FormData): Promise<FormResult> {
  const p = NewTask.safeParse(Object.fromEntries(fd));
  if (!p.success) return no("Completá qué hay que arreglar y las fechas.");
  const t = p.data;
  const ops = await getOps(t.propertyId);
  if (!ops) return no(NO);
  if (t.block && !t.unitId) return no("Para bloquear, elegí qué unidad.");
  // Limpieza puede avisar de un problema, pero sacar una unidad de la venta lo decide otro rol.
  if (t.block && !ops.fix)
    return no("Bloquear la unidad lo hace recepción o mantenimiento.");
  const db = createServiceClient();
  if (t.unitId) {
    const { data: u } = await db
      .from("units")
      .select("id")
      .eq("id", t.unitId)
      .eq("property_id", ops.propertyId)
      .maybeSingle();
    if (!u) return no(DESK_ERROR_TEXT.unidad_invalida);
  }
  const r = await createMaintenance(db, {
    orgId: ops.orgId,
    propertyId: ops.propertyId,
    unitId: t.unitId || null,
    title: t.title,
    details: t.details,
    priority: t.priority,
    block: t.block ? { startsOn: t.from, endsOn: t.to } : null,
    today: ops.today,
    userId: ops.userId,
  });
  if (!r.ok) return no(r.message);
  refresh();
  return { ok: true, message: "Tarea cargada." };
}

/** Cierra un pedido. Limpieza cierra los suyos; los de recepción los cierra recepción. */
export async function completeTaskAction(fd: FormData): Promise<FormResult> {
  const p = z
    .object({ propertyId: z.uuid(), taskId: z.uuid() })
    .safeParse(Object.fromEntries(fd));
  const ops = p.success ? await getOps(p.data.propertyId) : null;
  if (!p.success || !ops) return no(NO);
  const db = createServiceClient();
  const { data: t } = await db
    .from("tasks")
    .select("id, type")
    .eq("id", p.data.taskId)
    .eq("property_id", ops.propertyId)
    .maybeSingle();
  if (!t) return no("No encontré esa tarea.");
  if (!(ops.desk || (ops.clean && t.type === "housekeeping"))) return no(NO);
  if (
    !(await completeTask(db, {
      id: t.id,
      propertyId: ops.propertyId,
      userId: ops.userId,
    }))
  )
    return no("Esa tarea ya estaba cerrada.");
  refresh();
  return { ok: true };
}

export async function resolveMaintenanceAction(
  fd: FormData,
): Promise<FormResult> {
  const p = z
    .object({ propertyId: z.uuid(), taskId: z.uuid() })
    .safeParse(Object.fromEntries(fd));
  const ops = p.success ? await getOps(p.data.propertyId) : null;
  if (!p.success || !ops?.fix) return no(NO);
  const db = createServiceClient();
  const { data: t } = await db
    .from("tasks")
    .select("id")
    .eq("id", p.data.taskId)
    .eq("property_id", ops.propertyId)
    .maybeSingle();
  if (!t) return no("No encontré esa tarea.");
  const r = await resolveMaintenance(db, t.id, ops.propertyId, ops.userId);
  if (!r.ok) return no(r.message);
  refresh();
  return { ok: true };
}
