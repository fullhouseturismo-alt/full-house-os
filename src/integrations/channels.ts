// Despachador de mensajes salientes: decide con el dominio si se puede mandar y cuánto cuesta,
// lo manda por el adaptador del canal (WhatsApp, Instagram; el chat web solo se guarda) y deja
// registrado el mensaje, también si falló.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  loadConversationForSend,
  planOutbound,
  recordOutbound,
  renderTemplate,
  type ConversationForSend,
  type RecordOutboundInput,
} from "@/domain/messaging/outbound";
import { sendInstagramImage, sendInstagramText } from "./instagram/client";
import {
  sendMessage,
  WhatsAppError,
  type OutboundPayload,
} from "./whatsapp/client";

type Db = SupabaseClient<Database>;
type Enums = Database["public"]["Enums"];

export type SendContent =
  | {
      type: "text";
      body: string;
      /** Opciones para contestar tocando (solo WhatsApp). */
      options?: { button: string; items: { id: string; title: string }[] };
    }
  | { type: "template"; templateId: string; params: string[] }
  /** Foto por dirección pública (JPEG o PNG). */
  | { type: "image"; url: string; caption: string };

export type SendResult =
  | { ok: true; messageId: string }
  | {
      ok: false;
      reason:
        | "not_found"
        | "window_closed"
        | "template_not_approved"
        | "no_channel"
        | "send_failed";
      detail?: string;
    };

export async function channelIntegration(
  db: Db,
  c: Pick<ConversationForSend, "org_id" | "property_id">,
  provider: "whatsapp" | "instagram",
) {
  const { data } = await db
    .from("integrations")
    .select("id, org_id, property_id, external_ids, secret_id, status")
    .eq("org_id", c.org_id)
    .eq("property_id", c.property_id)
    .eq("provider", provider)
    .maybeSingle();
  return data;
}

export async function sendToConversation(
  db: Db,
  input: {
    orgId: string;
    conversationId: string;
    senderType: Enums["sender_type"];
    senderUserId?: string | null;
    content: SendContent;
    /** Completa un borrador del vendedor en vez de crear un mensaje nuevo. */
    draft?: RecordOutboundInput["draft"];
    /** Datos para reconocer la respuesta (encuestas). */
    meta?: Record<string, string>;
  },
): Promise<SendResult> {
  const c = await loadConversationForSend(
    db,
    input.conversationId,
    input.orgId,
  );
  if (!c) return { ok: false, reason: "not_found" };

  let body: string;
  let waPayload: OutboundPayload;
  let template: { name: string; category: "utility" | "marketing" } | null =
    null;
  if (input.content.type === "template") {
    const { data: t } = await db
      .from("message_templates")
      .select("name, language, category, body, status")
      .eq("id", input.content.templateId)
      .eq("property_id", c.property_id)
      .maybeSingle();
    if (!t || t.status !== "approved")
      return { ok: false, reason: "template_not_approved" };
    const category = t.category === "marketing" ? "marketing" : "utility";
    template = { name: t.name, category };
    body = renderTemplate(t.body, input.content.params);
    waPayload = {
      type: "template",
      name: t.name,
      language: t.language,
      params: input.content.params,
    };
  } else if (input.content.type === "image") {
    const { url, caption } = input.content;
    // En la bandeja y en el chat web queda el texto con la dirección de la foto.
    body = `Foto: ${caption}\n${url}`;
    waPayload = { type: "image", link: url, caption };
  } else {
    body = input.content.body.trim();
    const options = input.content.options;
    waPayload = options
      ? { type: "list", body, button: options.button, options: options.items }
      : { type: "text", body };
  }

  const plan = await planOutbound(
    db,
    c,
    template
      ? { type: "template", category: template.category }
      : { type: "text" },
  );
  if (!plan.ok) return { ok: false, reason: "window_closed" };

  const base = {
    conversation: c,
    senderType: input.senderType,
    senderUserId: input.senderUserId,
    body,
    category: plan.category,
    costMicros: plan.costMicros,
    meta: {
      ...input.meta,
      ...(template ? { template: template.name } : {}),
    } as Record<string, string>,
    draft: input.draft,
  };

  try {
    let externalId: string | null = null;
    if (c.channel === "whatsapp") {
      const integration = await channelIntegration(db, c, "whatsapp");
      if (!integration || !c.external_thread_id)
        return { ok: false, reason: "no_channel" };
      externalId = (
        await sendMessage(db, integration, c.external_thread_id, waPayload)
      ).id;
    } else if (c.channel === "instagram") {
      const integration = await channelIntegration(db, c, "instagram");
      if (!integration || !c.external_thread_id)
        return { ok: false, reason: "no_channel" };
      externalId = (
        await (input.content.type === "image"
          ? sendInstagramImage(
              db,
              integration,
              c.external_thread_id,
              input.content.url,
            )
          : sendInstagramText(db, integration, c.external_thread_id, body))
      ).id;
    } else if (c.channel !== "webchat") {
      return { ok: false, reason: "no_channel" };
    }
    const messageId = await recordOutbound(db, {
      ...base,
      externalId,
      status: "sent",
    });
    return { ok: true, messageId };
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Error desconocido";
    if (err instanceof WhatsAppError && err.windowClosed)
      return { ok: false, reason: "window_closed" };
    await recordOutbound(db, {
      ...base,
      externalId: null,
      status: "failed",
      meta: {
        ...base.meta,
        error: detail,
        ...(err instanceof WhatsAppError && err.code
          ? { error_code: err.code }
          : {}),
      },
    });
    return { ok: false, reason: "send_failed", detail };
  }
}
