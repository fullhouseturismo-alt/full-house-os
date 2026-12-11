// Borradores del vendedor IA (modo sombra y copiloto): aprobar (se envía tal cual), editar (se
// envía con los cambios y se guarda el texto original para aprender) o descartar.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { sendToConversation } from "./channels";

type Db = SupabaseClient<Database>;

export type DraftDecision =
  | { action: "approve" }
  | { action: "edit"; body: string }
  | { action: "reject" };

export type DraftResult =
  | { ok: true; sent: number }
  | {
      ok: false;
      reason:
        | "not_found"
        | "window_closed"
        | "send_failed"
        | "empty"
        | "no_channel"
        | "template_not_approved";
    };

/** Borradores pendientes de una conversación, en orden. */
export async function pendingDrafts(
  db: Db,
  orgId: string,
  conversationId: string,
) {
  const { data } = await db
    .from("messages")
    .select("id, body, meta, sent_at")
    .eq("org_id", orgId)
    .eq("conversation_id", conversationId)
    .eq("draft_status", "proposed")
    .order("sent_at");
  return data ?? [];
}

/**
 * Decide sobre un borrador. Al aprobar o editar se envía por el canal y el borrador pasa a ser
 * el mensaje enviado (no se duplica). Editar solo aplica a ese mensaje.
 */
export async function decideDraft(
  db: Db,
  input: {
    orgId: string;
    messageId: string;
    decision: DraftDecision;
    userId?: string | null;
  },
): Promise<DraftResult> {
  const { data: draft } = await db
    .from("messages")
    .select("id, conversation_id, body, meta, draft_status")
    .eq("id", input.messageId)
    .eq("org_id", input.orgId)
    .maybeSingle();
  if (!draft || draft.draft_status !== "proposed")
    return { ok: false, reason: "not_found" };

  if (input.decision.action === "reject") {
    await db
      .from("messages")
      .update({
        draft_status: "rejected",
        sender_user_id: input.userId ?? null,
      })
      .eq("id", draft.id);
    return { ok: true, sent: 0 };
  }

  const body =
    input.decision.action === "edit"
      ? input.decision.body.trim()
      : (draft.body ?? "").trim();
  if (!body) return { ok: false, reason: "empty" };
  const edited =
    input.decision.action === "edit" && body !== (draft.body ?? "").trim();
  const meta = (
    draft.meta && typeof draft.meta === "object" && !Array.isArray(draft.meta)
      ? draft.meta
      : {}
  ) as Record<string, Json>;
  const r = await sendToConversation(db, {
    orgId: input.orgId,
    conversationId: draft.conversation_id,
    senderType: "ai",
    senderUserId: input.userId ?? null,
    content: { type: "text", body },
    draft: {
      id: draft.id,
      status: edited ? "edited" : "approved",
      originalBody: draft.body ?? "",
      meta: { ...meta, approved_by: input.userId ?? "whatsapp" },
    },
  });
  if (!r.ok) return { ok: false, reason: r.reason };
  return { ok: true, sent: 1 };
}

/** Aprueba todos los borradores pendientes de la conversación (el "1" del encargado). */
export async function approveAllDrafts(
  db: Db,
  orgId: string,
  conversationId: string,
  userId?: string | null,
): Promise<DraftResult> {
  let sent = 0;
  for (const d of await pendingDrafts(db, orgId, conversationId)) {
    const r = await decideDraft(db, {
      orgId,
      messageId: d.id,
      decision: { action: "approve" },
      userId,
    });
    if (!r.ok) return r;
    sent += r.sent;
  }
  return sent ? { ok: true, sent } : { ok: false, reason: "not_found" };
}
