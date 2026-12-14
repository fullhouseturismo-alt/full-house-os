// Aviso al encargado cuando un calendario externo (iCal o Pxsol) ocupa noches ya vendidas acá:
// WhatsApp al número del encargado (si el hotel lo tiene conectado) más el registro en el panel.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OverbookingNotices } from "@/domain/channels/external-blocks";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { notifyManager } from "./notify-manager";

type Db = SupabaseClient<Database>;

export function overbookingNotices(db: Db): OverbookingNotices {
  return {
    async manager({ orgId, propertyId, text }) {
      const { data: p } = await db
        .from("properties")
        .select("settings")
        .eq("id", propertyId)
        .maybeSingle();
      await notifyManager(db, {
        orgId,
        propertyId,
        conversationId: null,
        guestId: null,
        kind: "overbooking",
        managerPhone: botSettingsFrom(p?.settings).manager_phone,
        text,
      });
    },
  };
}
