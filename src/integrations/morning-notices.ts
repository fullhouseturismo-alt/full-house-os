// Avisos que podían esperar y cayeron de noche: a la mañana, desde las 8 del hotel, el encargado
// recibe uno solo con todo junto. Lo corre la tarea de seguimientos cada 10 minutos.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { localHour, toLocalDateString } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";
import { NIGHT_TO, notifyManager } from "./notify-manager";

type Db = SupabaseClient<Database>;

const Props = z.object({ text: z.string(), digest: z.string().optional() });

/** Un texto con los avisos de la noche, sin repetir. */
export function digestText(texts: string[]): string {
  const unique = [...new Set(texts)];
  const lines = unique.slice(0, 6).map((t) => t.slice(0, 130));
  const more = unique.length - lines.length;
  return `De anoche quedaron ${unique.length === 1 ? "1 aviso" : `${unique.length} avisos`}: ${lines.join(" | ")}${more > 0 ? ` | y ${more} más en la bandeja` : ""}`;
}

export async function runMorningNotices(
  db: Db,
  now: Date = new Date(),
): Promise<number> {
  const { data, error } = await db
    .from("events")
    .select(
      "org_id, property_id, properties, occurred_at, property:properties!events_property_id_fkey(timezone, settings)",
    )
    .eq("name", "manager_notified")
    .gte("occurred_at", new Date(now.getTime() - 14 * 3_600_000).toISOString())
    .order("occurred_at")
    .limit(500);
  if (error) throw new Error(`avisos de la noche: ${error.message}`);
  const byProperty = new Map<string, typeof data>();
  for (const e of data)
    if (e.property_id)
      byProperty.set(e.property_id, [
        ...(byProperty.get(e.property_id) ?? []),
        e,
      ]);
  let sent = 0;
  for (const [propertyId, events] of byProperty) {
    const p = events[0]!.property;
    if (!p) continue;
    const hour = localHour(now, p.timezone);
    if (hour < NIGHT_TO || hour >= NIGHT_TO + 4) continue;
    const today = toLocalDateString(now, p.timezone);
    const parsed = events.map((e) => ({
      p: Props.safeParse(e.properties),
      deferred:
        (e.properties as { deferred?: boolean } | null)?.deferred === true,
    }));
    if (parsed.some((x) => x.p.success && x.p.data.digest === today)) continue;
    const texts = parsed.flatMap((x) =>
      x.deferred && x.p.success ? [x.p.data.text] : [],
    );
    if (!texts.length) continue;
    await notifyManager(db, {
      orgId: events[0]!.org_id,
      propertyId,
      conversationId: null,
      guestId: null,
      kind: "handoff",
      managerPhone: botSettingsFrom(p.settings).manager_phone,
      text: digestText(texts),
      digest: today,
    });
    sent++;
  }
  return sent;
}
