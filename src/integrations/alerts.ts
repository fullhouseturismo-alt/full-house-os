// Avisa al encargado por WhatsApp cuando aparece un aviso importante, una sola vez hasta que se
// resuelva. Los de menor urgencia quedan en la pantalla Avisos.
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAlerts } from "@/domain/alerts/load";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { notifyManager } from "./notify-manager";

type Db = SupabaseClient<Database>;

export async function notifyAlerts(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<{ notified: number }> {
  const { data: p, error } = await db
    .from("properties")
    .select("org_id, settings")
    .eq("id", propertyId)
    .single();
  if (error) throw new Error(`alojamiento: ${error.message}`);
  const { active, snoozed, notified } = await loadAlerts(db, propertyId, now);
  // Lo que se resolvió vuelve a avisar si pasa de nuevo.
  const alive = new Set([...active, ...snoozed].map((a) => a.key));
  const solved = [...notified].filter((k) => !alive.has(k));
  if (solved.length)
    await db
      .from("alert_states")
      .delete()
      .eq("property_id", propertyId)
      .in("key", solved);
  let count = 0;
  for (const a of active) {
    if (a.severity !== "high" || notified.has(a.key)) continue;
    await notifyManager(db, {
      orgId: p.org_id,
      propertyId,
      conversationId: null,
      guestId: null,
      kind: "alert",
      managerPhone: botSettingsFrom(p.settings).manager_phone,
      text: `${a.title}. ${a.text}`,
    });
    const { error: failed } = await db
      .from("alert_states")
      .upsert(
        {
          org_id: p.org_id,
          property_id: propertyId,
          key: a.key,
          notified_at: now.toISOString(),
        },
        { onConflict: "property_id,key" },
      );
    if (failed) throw new Error(`avisos: ${failed.message}`);
    count++;
  }
  return { notified: count };
}
