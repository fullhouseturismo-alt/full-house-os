// Avisos al hotel por reservas de OTA (nuevas, cambios, cancelaciones y choques): WhatsApp al
// encargado (si el número del hotel está conectado) más el registro en el panel.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ChannelNotices } from "@/domain/channels/channex-bookings";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { notifyManager } from "../notify-manager";

type Db = SupabaseClient<Database>;

export function channexNotices(db: Db): ChannelNotices {
  return {
    async manager({ orgId, propertyId, guestId, kind, text }) {
      const { data: p } = await db
        .from("properties")
        .select("settings")
        .eq("id", propertyId)
        .maybeSingle();
      await notifyManager(db, {
        orgId,
        propertyId,
        conversationId: null,
        guestId,
        kind,
        managerPhone: botSettingsFrom(p?.settings).manager_phone,
        text,
      });
    },
  };
}
