// Lecturas de los paneles de números. Las funciones de la base revisan el permiso de quien pregunta.
import "server-only";
import { OutlookData, PanelData } from "@/domain/revenue/panel";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

export async function loadPanel(
  db: Db,
  propertyId: string,
  from: string,
  to: string,
): Promise<PanelData> {
  const { data } = await db.rpc("revenue_panel", {
    p_property_id: propertyId,
    p_from: from,
    p_to: to,
  });
  return PanelData.parse(data);
}

export async function loadOutlook(
  db: Db,
  propertyId: string,
): Promise<OutlookData> {
  const { data } = await db.rpc("revenue_outlook", {
    p_property_id: propertyId,
  });
  return OutlookData.parse(data);
}
