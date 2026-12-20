// Chat con recepción desde el conserje: entra a la misma bandeja que el resto, como charla del
// huésped alojado. Lo contesta una persona, no el vendedor.
import type { SupabaseClient } from "@supabase/supabase-js";
import { ingestMessage, type InboundResult } from "@/domain/messaging/inbound";
import type { Database } from "@/lib/supabase/database.types";
import type { StayRef } from "./tasks";

type Db = SupabaseClient<Database>;

const threadOf = (reservationId: string) => `stay:${reservationId}`;

export async function sendGuestChat(
  db: Db,
  stay: StayRef & { guestId: string },
  m: { id: string; text: string; isDemo: boolean; name: string | null },
): Promise<InboundResult> {
  return ingestMessage(db, {
    orgId: stay.orgId,
    propertyId: stay.propertyId,
    isDemo: m.isDemo,
    channel: "webchat",
    threadId: threadOf(stay.reservationId),
    identifiers: {},
    profileName: m.name,
    externalId: `stay:${stay.reservationId}:${m.id}`,
    sentAt: new Date().toISOString(),
    text: m.text,
    stayGuestId: stay.guestId,
  });
}

export type ChatMessage = {
  id: string;
  from: "guest" | "hotel";
  text: string;
  at: string;
};

/** Lo suyo y lo que el hotel ya mandó: nunca borradores ni notas internas. */
export async function loadGuestChat(
  db: Db,
  stay: StayRef,
): Promise<ChatMessage[]> {
  const { data: conv, error } = await db
    .from("conversations")
    .select("id")
    .eq("org_id", stay.orgId)
    .eq("property_id", stay.propertyId)
    .eq("channel", "webchat")
    .eq("external_thread_id", threadOf(stay.reservationId))
    .maybeSingle();
  if (error) throw new Error(`chat: ${error.message}`);
  if (!conv) return [];
  const { data, error: readError } = await db
    .from("messages")
    .select("id, direction, body, sent_at, draft_status, status")
    .eq("conversation_id", conv.id)
    .neq("sender_type", "system")
    .order("sent_at", { ascending: false })
    .limit(100);
  if (readError) throw new Error(`chat: ${readError.message}`);
  return data
    .reverse()
    .filter(
      (m) =>
        m.direction === "in" ||
        (m.status !== "failed" &&
          (!m.draft_status ||
            m.draft_status === "approved" ||
            m.draft_status === "edited")),
    )
    .map((m) => ({
      id: m.id,
      from: m.direction === "in" ? "guest" : "hotel",
      text: m.body ?? "",
      at: m.sent_at,
    }));
}
