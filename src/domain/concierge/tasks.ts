// Pedidos del huésped: cada uno es una sola tarea en el tablero, con unidad, prioridad y hora
// objetivo. Los que llegan del conserje o de la charla usan una clave, así un doble toque o un
// mensaje leído dos veces no crea dos tareas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import {
  conciergeSettings,
  requestOptions,
  REQUESTS,
  type RequestKey,
} from "./settings";

type Db = SupabaseClient<Database>;
type Enums = Database["public"]["Enums"];

export type StayRef = {
  orgId: string;
  propertyId: string;
  reservationId: string;
  guestId: string | null;
  unitId: string | null;
};

export type TaskInput = {
  stay: StayRef;
  type: Enums["task_type"];
  title: string;
  details?: string | null;
  priority: "low" | "normal" | "high" | "urgent";
  minutes: number;
  origin: "guest_app" | "message" | "survey";
  /** Única por alojamiento: guest:, msg:, order: o pulse:. */
  ref: string;
  now?: Date;
};

/** Crea la tarea. Si ya existía con esa clave, devuelve la misma y `created: false`. */
export async function createGuestTask(
  db: Db,
  t: TaskInput,
): Promise<{ id: string; created: boolean }> {
  const now = t.now ?? new Date();
  const { data, error } = await db
    .from("tasks")
    .insert({
      org_id: t.stay.orgId,
      property_id: t.stay.propertyId,
      reservation_id: t.stay.reservationId,
      unit_id: t.stay.unitId,
      type: t.type,
      title: t.title.slice(0, 120),
      details: t.details?.trim().slice(0, 1000) || null,
      priority: t.priority,
      origin: t.origin,
      source_ref: t.ref,
      due_at: new Date(now.getTime() + t.minutes * 60_000).toISOString(),
    })
    .select("id")
    .single();
  if (error?.code === "23505") {
    const { data: same, error: readError } = await db
      .from("tasks")
      .select("id")
      .eq("property_id", t.stay.propertyId)
      .eq("source_ref", t.ref)
      .single();
    if (readError) throw new Error(`tarea: ${readError.message}`);
    return { id: same.id, created: false };
  }
  if (error) throw new Error(`tarea: ${error.message}`);
  await track(db, {
    orgId: t.stay.orgId,
    propertyId: t.stay.propertyId,
    guestId: t.stay.guestId,
    name: "request_created",
    dedupKey: `request:${data.id}`,
    source: t.origin === "message" ? "system" : "web",
    properties: {
      task_id: data.id,
      reservation_id: t.stay.reservationId,
      type: t.type,
      title: t.title,
      origin: t.origin,
    },
  });
  return { id: data.id, created: true };
}

/** Pedido del listado del alojamiento. Devuelve null si ese pedido está apagado. */
export async function createGuestRequest(
  db: Db,
  o: {
    stay: StayRef;
    settings: unknown;
    key: RequestKey;
    details: string;
    origin: "guest_app" | "message";
    ref: string;
    now?: Date;
  },
): Promise<{ id: string; created: boolean; minutes: number } | null> {
  const opt = requestOptions(conciergeSettings(o.settings)).find(
    (x) => x.key === o.key,
  );
  if (!opt?.on) return null;
  const def = REQUESTS[o.key];
  const detail = o.details.trim();
  const title =
    def.detail && detail ? `${def.label}: ${detail.slice(0, 80)}` : def.label;
  const r = await createGuestTask(db, {
    stay: o.stay,
    type: def.type,
    title,
    details: detail,
    priority: def.priority,
    minutes: opt.minutes,
    origin: o.origin,
    ref: o.ref,
    now: o.now,
  });
  return { ...r, minutes: opt.minutes };
}

export type TaskStatus = "open" | "in_progress" | "done";

/** Tarea vencida: pasó la hora objetivo y sigue sin hacerse. */
export function isOverdue(
  t: { due_at: string | null; status?: string },
  now: Date,
): boolean {
  return (
    !!t.due_at &&
    t.status !== "done" &&
    t.status !== "cancelled" &&
    new Date(t.due_at) < now
  );
}

/** "en 20 min", "vencida hace 2 h" */
export function dueText(dueAt: string, now: Date): string {
  const min = Math.round((new Date(dueAt).getTime() - now.getTime()) / 60_000);
  const abs = Math.abs(min);
  const t =
    abs < 60
      ? `${abs} min`
      : abs < 48 * 60
        ? `${Math.round(abs / 60)} h`
        : `${Math.round(abs / 1440)} días`;
  return min >= 0 ? `para dentro de ${t}` : `vencida hace ${t}`;
}

/** Cierra una tarea que no es de mantenimiento (esas liberan la unidad por su propio camino). */
export async function completeTask(
  db: Db,
  t: { id: string; propertyId: string; userId: string },
): Promise<boolean> {
  const { data, error } = await db
    .from("tasks")
    .update({ status: "done", completed_at: new Date().toISOString() })
    .eq("id", t.id)
    .eq("property_id", t.propertyId)
    .neq("type", "maintenance")
    .in("status", ["open", "in_progress"])
    .select(
      "id, org_id, title, type, source_ref, reservation_id, reservations(guest_id)",
    )
    .maybeSingle();
  if (error) throw new Error(`tarea: ${error.message}`);
  if (!data) return false;
  if (data.source_ref?.startsWith("order:"))
    await db
      .from("orders")
      .update({ status: "delivered" })
      .eq("id", data.source_ref.slice(6))
      .eq("property_id", t.propertyId)
      .neq("status", "cancelled");
  await track(db, {
    orgId: data.org_id,
    propertyId: t.propertyId,
    guestId: data.reservations?.guest_id ?? null,
    name: "task_completed",
    dedupKey: `task_completed:${data.id}`,
    source: "panel",
    properties: {
      task_id: data.id,
      type: data.type,
      title: data.title,
      by: t.userId,
      reservation_id: data.reservation_id ?? undefined,
    },
  });
  return true;
}
