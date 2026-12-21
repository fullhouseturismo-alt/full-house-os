// Adaptador de WhatsApp Cloud API (Graph API). Único lugar del sistema que habla con Meta
// por WhatsApp. Cada número (fila de `integrations`) puede estar en modo simulado:
// external_ids.mode = "mock", o WHATSAPP_MODE=mock para todos. En simulado no sale nada a Meta.
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export type WhatsAppIntegration = {
  id: string;
  org_id: string;
  property_id: string | null;
  external_ids: Json;
  secret_id: string | null;
};

export class WhatsAppError extends Error {
  constructor(
    message: string,
    readonly code?: number,
    readonly status?: number,
  ) {
    super(message);
    this.name = "WhatsAppError";
  }
  /** 131047: pasaron más de 24 h, hace falta plantilla. No reintentar. */
  get windowClosed() {
    return this.code === 131047;
  }
}

function ids(integration: WhatsAppIntegration): Record<string, string> {
  const raw = integration.external_ids;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([, v]) => typeof v === "string"),
  ) as Record<string, string>;
}

export function phoneNumberId(integration: WhatsAppIntegration): string | null {
  return ids(integration).phone_number_id ?? null;
}

export function isMock(integration: WhatsAppIntegration): boolean {
  return (
    process.env.WHATSAPP_MODE === "mock" || ids(integration).mode === "mock"
  );
}

const graphUrl = (path: string) =>
  `https://graph.facebook.com/${process.env.META_GRAPH_VERSION ?? "v25.0"}/${path}`;

async function accessToken(
  db: Db,
  integration: WhatsAppIntegration,
): Promise<string> {
  if (integration.secret_id) {
    const { data, error } = await db.rpc("read_secret", {
      p_id: integration.secret_id,
    });
    if (error || !data)
      throw new WhatsAppError("No se pudo leer el token del número");
    return data;
  }
  const testId = process.env.WHATSAPP_TEST_PHONE_NUMBER_ID;
  if (
    testId &&
    phoneNumberId(integration) === testId &&
    process.env.WHATSAPP_TEST_ACCESS_TOKEN
  ) {
    return process.env.WHATSAPP_TEST_ACCESS_TOKEN;
  }
  throw new WhatsAppError("El número no tiene token cargado");
}

async function graph<T>(
  db: Db,
  integration: WhatsAppIntegration,
  path: string,
  body?: unknown,
): Promise<T> {
  const token = await accessToken(db, integration);
  const res = await fetch(graphUrl(path), {
    method: body === undefined ? "GET" : "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number };
  } & T;
  if (!res.ok || json.error) {
    throw new WhatsAppError(
      json.error?.message ?? `Meta respondió ${res.status}`,
      json.error?.code,
      res.status,
    );
  }
  return json;
}

export type OutboundPayload =
  | { type: "text"; body: string }
  | { type: "template"; name: string; language: string; params: string[] }
  | { type: "image"; link: string; caption?: string }
  | {
      type: "interactive";
      body: string;
      buttons: { id: string; title: string }[];
    }
  | {
      /** Lista para elegir una opción (hasta 10). Los botones de Meta llegan solo a 3. */
      type: "list";
      body: string;
      button: string;
      options: { id: string; title: string }[];
    };

function toGraphMessage(to: string, p: OutboundPayload) {
  const base = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
  };
  switch (p.type) {
    case "text":
      return {
        ...base,
        type: "text",
        text: { body: p.body, preview_url: true },
      };
    case "template":
      return {
        ...base,
        type: "template",
        template: {
          name: p.name,
          language: { code: p.language },
          components: p.params.length
            ? [
                {
                  type: "body",
                  parameters: p.params.map((text) => ({ type: "text", text })),
                },
              ]
            : undefined,
        },
      };
    case "image":
      return {
        ...base,
        type: "image",
        image: { link: p.link, caption: p.caption },
      };
    case "list":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "list",
          body: { text: p.body },
          action: {
            button: p.button.slice(0, 20),
            sections: [
              {
                title: p.button.slice(0, 24),
                rows: p.options
                  .slice(0, 10)
                  .map((o) => ({ id: o.id, title: o.title.slice(0, 24) })),
              },
            ],
          },
        },
      };
    case "interactive":
      return {
        ...base,
        type: "interactive",
        interactive: {
          type: "button",
          body: { text: p.body },
          action: {
            buttons: p.buttons.slice(0, 3).map((b) => ({
              type: "reply",
              reply: { id: b.id, title: b.title.slice(0, 20) },
            })),
          },
        },
      };
  }
}

/** Envía un mensaje. `to` es el wa_id (solo dígitos). Devuelve el id de Meta (wamid). */
export async function sendMessage(
  db: Db,
  integration: WhatsAppIntegration,
  to: string,
  payload: OutboundPayload,
): Promise<{ id: string }> {
  if (isMock(integration)) return { id: `wamid.simulado.${randomUUID()}` };
  const pid = phoneNumberId(integration);
  if (!pid) throw new WhatsAppError("El número no tiene phone_number_id");
  const res = await graph<{ messages?: { id: string }[] }>(
    db,
    integration,
    `${pid}/messages`,
    toGraphMessage(to, payload),
  );
  const id = res.messages?.[0]?.id;
  if (!id) throw new WhatsAppError("Meta no devolvió el id del mensaje");
  return { id };
}

/** Marca leído el mensaje entrante y muestra "escribiendo..." (dura hasta 25 s o hasta responder). */
export async function markReadWithTyping(
  db: Db,
  integration: WhatsAppIntegration,
  wamid: string,
  typing = true,
) {
  if (isMock(integration)) return;
  const pid = phoneNumberId(integration);
  if (!pid) return;
  await graph(db, integration, `${pid}/messages`, {
    messaging_product: "whatsapp",
    status: "read",
    message_id: wamid,
    ...(typing ? { typing_indicator: { type: "text" } } : {}),
  });
}

/**
 * Baja un audio o imagen de Meta y lo guarda en el espacio "media" (carpeta del cliente).
 * En simulado el id es "mock:<ruta>" y el archivo ya está subido.
 */
export async function storeMedia(
  db: Db,
  integration: WhatsAppIntegration,
  mediaId: string,
  mime: string,
): Promise<{ path: string }> {
  if (mediaId.startsWith("mock:")) return { path: mediaId.slice(5) };
  const meta = await graph<{ url?: string; mime_type?: string }>(
    db,
    integration,
    mediaId,
  );
  if (!meta.url) throw new WhatsAppError("Meta no devolvió la URL del archivo");
  const token = await accessToken(db, integration);
  const file = await fetch(meta.url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!file.ok)
    throw new WhatsAppError(`No se pudo bajar el archivo (${file.status})`);
  const ext = extensionFor(meta.mime_type ?? mime);
  const path = `${integration.org_id}/whatsapp/${mediaId}.${ext}`;
  const { error } = await db.storage
    .from("media")
    .upload(path, await file.arrayBuffer(), {
      contentType: meta.mime_type ?? mime,
      upsert: true,
    });
  if (error) throw error;
  return { path };
}

export function extensionFor(mime: string): string {
  const m = mime.split(";")[0]!.trim();
  const map: Record<string, string> = {
    "audio/ogg": "ogg",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/aac": "aac",
    "audio/amr": "amr",
    "audio/webm": "webm",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "application/pdf": "pdf",
  };
  return map[m] ?? "bin";
}

export type TemplateDefinition = {
  name: string;
  language: string;
  category: "UTILITY" | "MARKETING";
  body: string;
  examples: string[];
  /** Botones de respuesta rápida (hasta 10, de 25 letras). */
  buttons?: string[];
};

/** Plantillas de la cuenta (WABA). */
export async function listTemplates(db: Db, integration: WhatsAppIntegration) {
  const waba = ids(integration).waba_id;
  if (isMock(integration) || !waba) return [];
  const res = await graph<{
    data?: {
      id: string;
      name: string;
      status: string;
      language: string;
      category: string;
    }[];
  }>(db, integration, `${waba}/message_templates?limit=200`);
  return res.data ?? [];
}

/** Manda una plantilla a aprobación de Meta. */
export async function createTemplate(
  db: Db,
  integration: WhatsAppIntegration,
  t: TemplateDefinition,
) {
  const waba = ids(integration).waba_id;
  if (isMock(integration) || !waba)
    return { id: `simulado-${t.name}`, status: "APPROVED" };
  return graph<{ id: string; status: string }>(
    db,
    integration,
    `${waba}/message_templates`,
    {
      name: t.name,
      language: t.language,
      category: t.category,
      components: [
        {
          type: "BODY",
          text: t.body,
          ...(t.examples.length
            ? { example: { body_text: [t.examples] } }
            : {}),
        },
        ...(t.buttons?.length
          ? [
              {
                type: "BUTTONS",
                buttons: t.buttons.map((text) => ({
                  type: "QUICK_REPLY",
                  text: text.slice(0, 25),
                })),
              },
            ]
          : []),
      ],
    },
  );
}
