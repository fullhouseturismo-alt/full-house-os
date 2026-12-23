"use server";
import { after } from "next/server";
// Acciones de la bandeja: responder, tomar control, devolver al bot, decidir borradores del
// vendedor, cambiar su modo y simular un mensaje entrante (solo en números simulados).
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { sendToConversation, type SendResult } from "@/integrations/channels";
import { processInstagramPayload } from "@/integrations/instagram/process";
import { isMock, extensionFor } from "@/integrations/whatsapp/client";
import {
  processStoredEvent,
  storeWebhookEvent,
} from "@/integrations/whatsapp/process";
import { normalizePhone } from "@/domain/identity/normalize";
import { getPanelContext } from "@/lib/auth";
import type { Json } from "@/lib/supabase/database.types";
import { canSell } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { afterInbound } from "@/trigger/enqueue";
import { decideDraft } from "@/integrations/drafts";
import { BOT_MODES } from "@/domain/sales/bot-settings";

export type ActionState = { ok: boolean; message: string | null };

const ERRORS: Record<Exclude<SendResult, { ok: true }>["reason"], string> = {
  not_found: "No se encontró la conversación.",
  window_closed:
    "Pasaron más de 24 horas desde el último mensaje del huésped: hay que usar una plantilla aprobada.",
  template_not_approved: "Esa plantilla todavía no está aprobada por Meta.",
  no_channel: "El canal de esta conversación no está conectado.",
  send_failed: "No se pudo enviar. Quedó marcado como fallido para reintentar.",
};

/** Conversación que el usuario puede tocar (RLS con su sesión) y su organización. */
async function conversationFor(conversationId: string) {
  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data } = await supabase
    .from("conversations")
    .select("id, org_id, property_id")
    .eq("id", conversationId)
    .maybeSingle();
  if (!data || !canSell(ctx, data.org_id, data.property_id)) return null;
  return { ctx, supabase, conversation: data };
}

const Send = z.object({
  conversationId: z.uuid(),
  mode: z.enum(["text", "template"]),
  body: z.string().trim().max(4096).optional(),
  templateId: z.uuid().optional(),
  params: z.array(z.string().trim().max(200)).max(10).default([]),
});

export async function sendReplyAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = Send.safeParse({
    conversationId: formData.get("conversationId"),
    mode: formData.get("mode"),
    body: formData.get("body") ?? undefined,
    templateId: formData.get("templateId") || undefined,
    params: formData.getAll("param").map(String),
  });
  if (!parsed.success) return { ok: false, message: "Revisá el mensaje." };
  const input = parsed.data;
  if (input.mode === "text" && !input.body)
    return { ok: false, message: "Escribí un mensaje." };
  if (input.mode === "template" && !input.templateId)
    return { ok: false, message: "Elegí una plantilla." };

  const found = await conversationFor(input.conversationId);
  if (!found)
    return {
      ok: false,
      message: "No tenés permiso para responder esta conversación.",
    };

  const db = createServiceClient();
  const result = await sendToConversation(db, {
    orgId: found.conversation.org_id,
    conversationId: input.conversationId,
    senderType: "human",
    senderUserId: found.ctx.user.id,
    content:
      input.mode === "template"
        ? {
            type: "template",
            templateId: input.templateId!,
            params: input.params,
          }
        : { type: "text", body: input.body! },
  });
  if (!result.ok) return { ok: false, message: ERRORS[result.reason] };

  // Quien responde a mano toma la conversación: el bot no le pisa la charla.
  await found.supabase
    .from("conversations")
    .update({
      bot_state: "paused_by_human",
      assigned_user_id: found.ctx.user.id,
    })
    .eq("id", input.conversationId);
  revalidatePath("/bandeja");
  return { ok: true, message: null };
}

export async function takeControlAction(formData: FormData) {
  const found = await conversationFor(String(formData.get("conversationId")));
  if (!found) return;
  await found.supabase
    .from("conversations")
    .update({
      bot_state: "paused_by_human",
      assigned_user_id: found.ctx.user.id,
    })
    .eq("id", found.conversation.id);
  revalidatePath("/bandeja");
}

const Draft = z.object({
  messageId: z.uuid(),
  conversationId: z.uuid(),
  decision: z.enum(["approve", "edit", "reject"]),
  body: z.string().trim().max(4096).optional(),
});

/** Aprobar, editar o descartar un borrador del vendedor. */
export async function decideDraftAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const parsed = Draft.safeParse({
    messageId: formData.get("messageId"),
    conversationId: formData.get("conversationId"),
    decision: formData.get("decision"),
    body: formData.get("body") ?? undefined,
  });
  if (!parsed.success) return { ok: false, message: "Revisá el borrador." };
  const input = parsed.data;
  const found = await conversationFor(input.conversationId);
  if (!found)
    return { ok: false, message: "No tenés permiso en esta conversación." };
  if (input.decision === "edit" && !input.body)
    return { ok: false, message: "El mensaje quedó vacío." };
  const result = await decideDraft(createServiceClient(), {
    orgId: found.conversation.org_id,
    messageId: input.messageId,
    userId: found.ctx.user.id,
    decision:
      input.decision === "edit"
        ? { action: "edit", body: input.body! }
        : { action: input.decision },
  });
  revalidatePath("/bandeja");
  if (!result.ok)
    return {
      ok: false,
      message:
        result.reason === "not_found"
          ? "Ese borrador ya se resolvió."
          : result.reason === "empty"
            ? "El mensaje quedó vacío."
            : ERRORS[result.reason],
    };
  return { ok: true, message: null };
}

const Mode = z.object({
  conversationId: z.uuid(),
  mode: z.enum(["default", ...BOT_MODES]),
});

/** Modo del vendedor solo para esta conversación (o volver al del alojamiento). */
export async function setConversationModeAction(formData: FormData) {
  const parsed = Mode.safeParse({
    conversationId: formData.get("conversationId"),
    mode: formData.get("mode"),
  });
  if (!parsed.success) return;
  const found = await conversationFor(parsed.data.conversationId);
  if (!found) return;
  await found.supabase
    .from("conversations")
    .update({
      bot_mode_override:
        parsed.data.mode === "default" ? null : parsed.data.mode,
    })
    .eq("id", found.conversation.id);
  revalidatePath("/bandeja");
}

export async function returnToBotAction(formData: FormData) {
  const found = await conversationFor(String(formData.get("conversationId")));
  if (!found) return;
  await found.supabase
    .from("conversations")
    .update({ bot_state: "active", assigned_user_id: null })
    .eq("id", found.conversation.id);
  revalidatePath("/bandeja");
}

const Simulate = z.object({
  channel: z.enum(["whatsapp", "instagram"]),
  name: z.string().trim().min(1).max(80),
  phone: z.string().trim().max(40),
  text: z.string().trim().max(2000).optional(),
  fromAd: z.boolean(),
});

/** Arma un webhook igual al de Meta y lo procesa por el mismo camino que uno real. */
export async function simulateInboundAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const ctx = await getPanelContext();
  const property = ctx.current;
  if (!property || !canSell(ctx, property.orgId, property.id))
    return { ok: false, message: "No tenés permiso en este alojamiento." };
  const parsed = Simulate.safeParse({
    channel: formData.get("channel") ?? "whatsapp",
    name: formData.get("name"),
    phone: formData.get("phone") ?? "",
    text: formData.get("text") || undefined,
    fromAd: formData.get("fromAd") === "on",
  });
  if (!parsed.success)
    return { ok: false, message: "Completá nombre y mensaje." };
  const input = parsed.data;
  const audio = formData.get("audio");
  const hasAudio = audio instanceof File && audio.size > 0;
  if (!input.text && !hasAudio)
    return { ok: false, message: "Escribí un mensaje o subí un audio." };
  if (hasAudio && audio.size > 4 * 1000 * 1000)
    return { ok: false, message: "El audio pesa más de 4 MB." };

  const db = createServiceClient();
  const { data: integration } = await db
    .from("integrations")
    .select("id, org_id, property_id, external_ids, secret_id")
    .eq("property_id", property.id)
    .eq("provider", input.channel)
    .maybeSingle();
  const ids = (integration?.external_ids ?? {}) as Record<string, string>;
  if (
    !integration ||
    (input.channel === "whatsapp" ? !isMock(integration) : ids.mode !== "mock")
  ) {
    return {
      ok: false,
      message: "La simulación solo anda con números simulados.",
    };
  }

  const now = Math.floor(Date.now() / 1000);
  if (input.channel === "instagram") {
    const senderId = `sim-ig-${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    const igResult = await processInstagramPayload(db, {
      object: "instagram",
      entry: [
        {
          id: ids.ig_account_id,
          time: now,
          messaging: [
            {
              sender: { id: senderId },
              recipient: { id: ids.ig_account_id },
              timestamp: Date.now(),
              message: {
                mid: `sim-${randomUUID()}`,
                text: input.text ?? "[audio]",
              },
            },
          ],
        },
      ],
    });
    after(() => afterInbound(db, igResult));
    revalidatePath("/bandeja");
    return { ok: true, message: "Mensaje de Instagram simulado." };
  }

  const phone = normalizePhone(input.phone);
  if (!phone)
    return {
      ok: false,
      message: "El teléfono no parece válido (ejemplo: 351 15 555 1234).",
    };
  const waId = phone.slice(1);

  let message: Record<string, Json>;
  if (hasAudio) {
    const path = `${property.orgId}/simulado/${randomUUID()}.${extensionFor(audio.type || "audio/ogg")}`;
    const { error } = await db.storage
      .from("media")
      .upload(path, await audio.arrayBuffer(), {
        contentType: audio.type || "audio/ogg",
      });
    if (error) return { ok: false, message: "No se pudo subir el audio." };
    message = {
      type: "audio",
      audio: {
        id: `mock:${path}`,
        mime_type: audio.type || "audio/ogg",
        voice: true,
      },
    };
  } else {
    message = { type: "text", text: { body: input.text! } };
  }
  const wamid = `wamid.simulado.${randomUUID()}`;
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "simulado",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: {
                phone_number_id: ids.phone_number_id,
                display_phone_number: ids.display_phone ?? "",
              },
              contacts: [{ profile: { name: input.name }, wa_id: waId }],
              messages: [
                {
                  from: waId,
                  id: wamid,
                  timestamp: String(now),
                  ...message,
                  ...(input.fromAd
                    ? {
                        referral: {
                          source_type: "ad",
                          source_id: "simulado-anuncio-verano",
                          headline: "Escapada a las sierras",
                          ctwa_clid: `sim-ctwa-${randomUUID().slice(0, 8)}`,
                        },
                      }
                    : {}),
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const stored = await storeWebhookEvent(db, "whatsapp", wamid, payload);
  if (stored.duplicate) return { ok: true, message: null };
  const result = await processStoredEvent(db, stored.id);
  if (result) after(() => afterInbound(db, result));
  revalidatePath("/bandeja");
  return {
    ok: true,
    message: hasAudio
      ? "Audio simulado: en unos segundos aparece transcripto."
      : "Mensaje simulado.",
  };
}
