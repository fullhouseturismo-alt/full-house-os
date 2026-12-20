// Aviso de tareas vencidas: si un pedido o un arreglo pasó su hora objetivo y sigue sin hacerse, se
// le avisa al encargado una sola vez (WhatsApp si está conectado, y siempre queda en el panel).
import type { SupabaseClient } from "@supabase/supabase-js";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { notifyManager } from "./notify-manager";

type Db = SupabaseClient<Database>;

export async function runTaskAlerts(
  db: Db,
  opts: { propertyId?: string; now?: Date } = {},
): Promise<{ notified: number }> {
  const now = opts.now ?? new Date();
  let q = db
    .from("tasks")
    .select(
      "id, org_id, property_id, title, due_at, units(name), properties(settings)",
    )
    .in("status", ["open", "in_progress"])
    .is("overdue_notified_at", null)
    // La limpieza de salida que arma el sistema tiene su propio tablero.
    .neq("origin", "system")
    .lt("due_at", now.toISOString())
    // Lo que venció hace más de un día ya se ve en el tablero: avisar ahora sería ruido.
    .gt("due_at", new Date(now.getTime() - 86_400_000).toISOString())
    .order("due_at")
    .limit(200);
  if (opts.propertyId) q = q.eq("property_id", opts.propertyId);
  const { data, error } = await q;
  if (error) throw new Error(`tareas vencidas: ${error.message}`);
  let notified = 0;
  for (const t of data) {
    // La toma una sola vuelta: dos corridas a la vez no avisan dos veces.
    const { data: mine } = await db
      .from("tasks")
      .update({ overdue_notified_at: now.toISOString() })
      .eq("id", t.id)
      .is("overdue_notified_at", null)
      .select("id");
    if (!mine?.length || !t.property_id) continue;
    const late = Math.max(
      1,
      Math.round((now.getTime() - new Date(t.due_at!).getTime()) / 60_000),
    );
    await notifyManager(db, {
      orgId: t.org_id,
      propertyId: t.property_id,
      conversationId: null,
      guestId: null,
      kind: "task",
      managerPhone: botSettingsFrom(t.properties?.settings).manager_phone,
      text: `Tarea vencida hace ${late} min: ${t.title}${t.units?.name ? ` (${t.units.name})` : ""}. Miralo en Limpieza y mantenimiento.`,
    });
    notified++;
  }
  return { notified };
}
