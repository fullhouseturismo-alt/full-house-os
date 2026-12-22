// Aviso al encargado del alojamiento por WhatsApp (plantilla utility) cuando el vendedor deja un
// borrador o pide una persona. Siempre queda registrado como evento "manager_notified", que el
// panel muestra; el WhatsApp sale solo si el número del hotel está conectado de verdad.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { channelIntegration } from "./channels";
import { isMock, sendMessage } from "./whatsapp/client";

type Db = SupabaseClient<Database>;

export type ManagerNotice = {
  orgId: string;
  propertyId: string;
  /** Puede faltar si el aviso no viene de una conversación (seña por la web, transferencia). */
  conversationId: string | null;
  guestId: string | null;
  kind:
    | "draft"
    | "handoff"
    | "deposit"
    | "overbooking"
    | "channel"
    | "task"
    | "alert"
    | "report";
  managerPhone: string | null | undefined;
  /** Texto corto: quién, qué pidió y qué hacer. */
  text: string;
};

export async function notifyManager(
  db: Db,
  notice: ManagerNotice,
): Promise<{ sent: boolean }> {
  let sent = false;
  let error: string | undefined;
  if (notice.managerPhone) {
    const integration = await channelIntegration(
      db,
      { org_id: notice.orgId, property_id: notice.propertyId },
      "whatsapp",
    );
    if (integration && !isMock(integration)) {
      try {
        await sendMessage(
          db,
          integration,
          notice.managerPhone.replace(/^\+/, ""),
          {
            type: "template",
            name: process.env.WHATSAPP_MANAGER_TEMPLATE || "aviso_encargado",
            language: "es_AR",
            params: [notice.text.slice(0, 900)],
          },
        );
        sent = true;
      } catch (err) {
        error = err instanceof Error ? err.message : "Error desconocido";
      }
    }
  }
  await track(db, {
    orgId: notice.orgId,
    propertyId: notice.propertyId,
    guestId: notice.guestId,
    name: "manager_notified",
    dedupKey: `manager:${notice.kind}:${notice.conversationId ?? notice.propertyId}:${Date.now()}`,
    source: "system",
    properties: {
      conversation_id: notice.conversationId,
      kind: notice.kind,
      text: notice.text,
      whatsapp_sent: sent,
      error,
    },
  });
  return { sent };
}
