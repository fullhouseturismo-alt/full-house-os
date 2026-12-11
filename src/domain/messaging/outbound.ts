// Mensaje saliente: decide si se puede mandar (ventana de 24 h), qué categoría paga y cuánto
// cuesta, y lo registra con su evento. El envío real lo hace el adaptador del canal.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import {
  costMicros,
  type PricingCategory,
} from "@/integrations/whatsapp/pricing";
import { track } from "@/domain/events/track";
import {
  pricingFor,
  windowState,
  type OutboundKind,
  type WindowState,
} from "./window";

type Db = SupabaseClient<Database>;
type Enums = Database["public"]["Enums"];

export type ConversationForSend = {
  id: string;
  org_id: string;
  property_id: string;
  guest_id: string | null;
  channel: Enums["channel"];
  external_thread_id: string | null;
  last_inbound_at: string | null;
  free_entry_window_expires_at: string | null;
  created_at: string;
  is_demo: boolean;
};

export async function loadConversationForSend(
  db: Db,
  conversationId: string,
  orgId: string,
): Promise<ConversationForSend | null> {
  const { data } = await db
    .from("conversations")
    .select(
      "id, org_id, property_id, guest_id, channel, external_thread_id, last_inbound_at, free_entry_window_expires_at, created_at, is_demo",
    )
    .eq("id", conversationId)
    .eq("org_id", orgId)
    .maybeSingle();
  return data;
}

/** Ventana de la conversación, mirando también cuándo respondió el hotel por primera vez. */
export async function conversationWindow(
  db: Db,
  c: ConversationForSend,
  now = new Date(),
): Promise<WindowState> {
  const { data: first } = await db
    .from("messages")
    .select("sent_at")
    .eq("conversation_id", c.id)
    .eq("direction", "out")
    .is("draft_status", null)
    .order("sent_at")
    .limit(1);
  return windowState(
    {
      lastInboundAt: c.last_inbound_at,
      createdAt: c.created_at,
      freeEntryExpiresAt: c.free_entry_window_expires_at,
      firstOutboundAt: first?.[0]?.sent_at ?? null,
    },
    now,
  );
}

/** Mensajes de servicio de WhatsApp enviados este mes (UTC) por el número del alojamiento. */
export async function serviceMessagesThisMonth(
  db: Db,
  propertyId: string,
  now = new Date(),
): Promise<number> {
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  ).toISOString();
  const { count } = await db
    .from("messages")
    .select("id, conversations!inner(property_id, channel)", {
      count: "exact",
      head: true,
    })
    .eq("conversations.property_id", propertyId)
    .eq("conversations.channel", "whatsapp")
    .eq("direction", "out")
    .in("pricing_category", ["free_tier", "service"])
    .gte("sent_at", monthStart);
  return count ?? 0;
}

export type SendPlan =
  | { ok: true; category: PricingCategory | null; costMicros: number }
  | { ok: false; reason: "window_closed" };

/** Qué paga el mensaje. Solo WhatsApp tiene costo por mensaje; Instagram respeta la ventana de 24 h. */
export async function planOutbound(
  db: Db,
  c: ConversationForSend,
  kind: OutboundKind,
  now = new Date(),
): Promise<SendPlan> {
  const state = await conversationWindow(db, c, now);
  if (c.channel === "webchat")
    return { ok: true, category: null, costMicros: 0 };
  if (c.channel !== "whatsapp") {
    return state.serviceOpen
      ? { ok: true, category: null, costMicros: 0 }
      : { ok: false, reason: "window_closed" };
  }
  const used =
    kind.type === "text" && !state.freeEntryOpen
      ? await serviceMessagesThisMonth(db, c.property_id, now)
      : 0;
  const decision = pricingFor(kind, state, used, "AR", now);
  if (!decision.ok) return decision;
  return {
    ok: true,
    category: decision.category,
    costMicros: costMicros(decision.category, "AR", now),
  };
}

export type RecordOutboundInput = {
  conversation: ConversationForSend;
  senderType: Enums["sender_type"];
  senderUserId?: string | null;
  body: string;
  externalId: string | null;
  status: "queued" | "sent" | "failed";
  category: PricingCategory | null;
  costMicros: number;
  meta?: Record<string, Json>;
  /** Si viene, se completa ese borrador del vendedor en vez de crear un mensaje nuevo. */
  draft?: {
    id: string;
    status: "approved" | "edited";
    originalBody: string;
    meta: Record<string, Json>;
  };
};

export async function recordOutbound(
  db: Db,
  input: RecordOutboundInput,
): Promise<string> {
  const c = input.conversation;
  const row = {
    org_id: c.org_id,
    conversation_id: c.id,
    direction: "out",
    sender_type: input.senderType,
    sender_user_id: input.senderUserId ?? null,
    body: input.body,
    external_id: input.externalId,
    status: input.status,
    pricing_category: input.status === "failed" ? null : input.category,
    cost_micros: input.status === "failed" ? 0 : input.costMicros,
    meta: input.meta ?? {},
  };
  const { data, error } = input.draft
    ? await db
        .from("messages")
        .update({
          body: row.body,
          external_id: row.external_id,
          status: row.status,
          pricing_category: row.pricing_category,
          cost_micros: row.cost_micros,
          sender_user_id: row.sender_user_id,
          // Fallido: vuelve a quedar como borrador para reintentar; si salió, cuenta como respuesta.
          draft_status:
            input.status === "failed" ? "proposed" : input.draft.status,
          sent_at: new Date().toISOString(),
          meta: {
            ...input.draft.meta,
            ...(input.meta ?? {}),
            ...(input.draft.status === "edited"
              ? { original_body: input.draft.originalBody }
              : {}),
          },
        })
        .eq("id", input.draft.id)
        .eq("draft_status", "proposed")
        .select("id, sent_at")
        .single()
    : await db.from("messages").insert(row).select("id, sent_at").single();
  if (error) throw error;
  if (input.status !== "failed") {
    await track(db, {
      orgId: c.org_id,
      propertyId: c.property_id,
      guestId: c.guest_id,
      name: "message_sent",
      dedupKey: `msg-out:${data.id}`,
      source: input.senderType === "human" ? "panel" : "system",
      channel: c.channel,
      occurredAt: data.sent_at,
      properties: {
        conversation_id: c.id,
        sender: input.senderType,
        pricing_category: input.category ?? undefined,
      },
    });
  }
  return data.id;
}

/** Arma el texto de una plantilla con sus variables {{1}}, {{2}}... */
export function renderTemplate(body: string, params: string[]): string {
  return body.replace(
    /\{\{(\d+)\}\}/g,
    (_, n: string) => params[Number(n) - 1] ?? `{{${n}}}`,
  );
}
