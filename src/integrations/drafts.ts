// Borradores del vendedor IA (modo sombra y copiloto): aprobar (se envía tal cual), editar (se
// envía con los cambios y se guarda el texto original para aprender) o descartar. Editar y
// descartar dejan una fila en ai_corrections (versión del bot contra la final de la persona).
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { scheduleFollowups } from "@/domain/sales/followups";
import type { Database, Json } from "@/lib/supabase/database.types";
import { SELLER_PROMPT_VERSION } from "@/ai/prompts/seller";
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
    .select(
      "id, conversation_id, body, meta, draft_status, conversations(property_id)",
    )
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
    await recordCorrection(db, input.orgId, draft, {
      kind: "rejected",
      finalText: null,
      userId: input.userId ?? null,
    });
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
  if (edited)
    await recordCorrection(db, input.orgId, draft, {
      kind: "edited",
      finalText: body,
      userId: input.userId ?? null,
    });
  // Las fotos que había elegido el vendedor salen con el último mensaje.
  for (const p of DraftPhotos.catch([]).parse(meta.photos))
    await sendToConversation(db, {
      orgId: input.orgId,
      conversationId: draft.conversation_id,
      senderType: "ai",
      content: { type: "image", ...p },
    });
  const agreed = z.iso.datetime().safeParse(meta.followup_at);
  await scheduleFollowups(
    db,
    draft.conversation_id,
    new Date(),
    agreed.success ? new Date(agreed.data) : null,
  ).catch((err: unknown) =>
    console.error("No se programaron los seguimientos", err),
  );
  return { ok: true, sent: 1 };
}

const DraftPhotos = z.array(z.object({ url: z.url(), caption: z.string() }));

/** Guarda la corrección para la revisión semanal. Si falla, no frena el envío. */
async function recordCorrection(
  db: Db,
  orgId: string,
  draft: {
    id: string;
    conversation_id: string;
    body: string | null;
    meta: Json;
    conversations: { property_id: string } | null;
  },
  c: {
    kind: "edited" | "rejected";
    finalText: string | null;
    userId: string | null;
  },
): Promise<void> {
  if (!draft.conversations) return;
  const meta =
    draft.meta && typeof draft.meta === "object" && !Array.isArray(draft.meta)
      ? draft.meta
      : {};
  const version =
    typeof meta.prompt_version === "string"
      ? meta.prompt_version
      : SELLER_PROMPT_VERSION;
  const { error } = await db.from("ai_corrections").insert({
    org_id: orgId,
    property_id: draft.conversations.property_id,
    conversation_id: draft.conversation_id,
    message_id: draft.id,
    draft_text: draft.body ?? "",
    final_text: c.finalText,
    kind: c.kind,
    corrected_by: c.userId,
    prompt_version: version,
  });
  if (error)
    console.error("No se guardó la corrección", draft.id, error.message);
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
