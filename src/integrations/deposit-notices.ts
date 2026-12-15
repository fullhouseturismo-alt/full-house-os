// Avisos del flujo de seña con los canales reales: al huésped por su conversación (WhatsApp,
// Instagram o chat web) y al encargado por WhatsApp (plantilla) más el registro en el panel.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DepositNotices } from "@/domain/pms/deposit";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { sendToConversation } from "./channels";
import { notifyManager } from "./notify-manager";
import { sendBookingEmail } from "./web-booking-emails";

type Db = SupabaseClient<Database>;

export function depositNotices(db: Db): DepositNotices {
  return {
    async guest({ orgId, conversationId, text }) {
      const r = await sendToConversation(db, {
        orgId,
        conversationId,
        senderType: "system",
        content: { type: "text", body: text },
      });
      return r.ok ? { sent: true } : { sent: false, reason: r.reason };
    },
    async booking({ quoteId, kind, amountCents, guestLink }) {
      const r = await sendBookingEmail(db, quoteId, kind, { amountCents, guestLink });
      return { sent: r.status === "sent" };
    },
    async manager(n) {
      const { data: p } = await db
        .from("properties")
        .select("settings")
        .eq("id", n.propertyId)
        .maybeSingle();
      await notifyManager(db, {
        ...n,
        managerPhone: botSettingsFrom(p?.settings).manager_phone,
      });
    },
  };
}
