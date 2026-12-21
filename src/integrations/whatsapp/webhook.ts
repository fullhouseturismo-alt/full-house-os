// Webhook de WhatsApp: verificación de la firma y lectura del cuerpo que manda Meta.
// Devuelve mensajes y estados ya normalizados para que el dominio no dependa del formato de Meta.
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

/** Firma X-Hub-Signature-256: HMAC SHA-256 del cuerpo crudo con el app secret. */
export function verifySignature(
  rawBody: string,
  header: string | null,
  appSecret: string,
): boolean {
  if (!header?.startsWith("sha256=") || !appSecret) return false;
  const expected = Buffer.from(
    createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex"),
    "hex",
  );
  const given = Buffer.from(header.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signBody(rawBody: string, appSecret: string): string {
  return `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;
}

const media = z.object({
  id: z.string(),
  mime_type: z.string().optional(),
  caption: z.string().optional(),
});

const Message = z.object({
  from: z.string(),
  id: z.string(),
  timestamp: z.string(),
  type: z.string(),
  text: z.object({ body: z.string() }).optional(),
  audio: media.optional(),
  voice: media.optional(),
  image: media.optional(),
  video: media.optional(),
  document: media.extend({ filename: z.string().optional() }).optional(),
  sticker: media.optional(),
  location: z
    .object({
      latitude: z.number(),
      longitude: z.number(),
      name: z.string().optional(),
    })
    .optional(),
  button: z
    .object({ text: z.string(), payload: z.string().optional() })
    .optional(),
  interactive: z
    .object({
      button_reply: z.object({ id: z.string(), title: z.string() }).optional(),
      list_reply: z.object({ id: z.string(), title: z.string() }).optional(),
    })
    .optional(),
  referral: z
    .object({
      source_url: z.string().optional(),
      source_id: z.string().optional(),
      source_type: z.string().optional(),
      headline: z.string().optional(),
      body: z.string().optional(),
      ctwa_clid: z.string().optional(),
    })
    .optional(),
});

const Status = z.object({
  id: z.string(),
  status: z
    .enum(["sent", "delivered", "read", "failed", "deleted"])
    .or(z.string()),
  timestamp: z.string(),
  recipient_id: z.string().optional(),
  errors: z
    .array(
      z.object({ code: z.number().optional(), title: z.string().optional() }),
    )
    .optional(),
  pricing: z
    .object({
      category: z.string().optional(),
      billable: z.boolean().optional(),
    })
    .optional(),
});

const Payload = z.object({
  object: z.string(),
  entry: z.array(
    z.object({
      id: z.string(),
      changes: z.array(
        z.object({
          field: z.string(),
          value: z
            .object({
              metadata: z
                .object({
                  phone_number_id: z.string(),
                  display_phone_number: z.string().optional(),
                })
                .optional(),
              contacts: z
                .array(
                  z.object({
                    wa_id: z.string(),
                    profile: z
                      .object({ name: z.string().optional() })
                      .optional(),
                  }),
                )
                .optional(),
              messages: z.array(z.unknown()).optional(),
              statuses: z.array(z.unknown()).optional(),
            })
            .passthrough(),
        }),
      ),
    }),
  ),
});

export type InboundMedia = {
  id: string;
  mime: string;
  kind: "audio" | "image" | "video" | "document" | "sticker";
};

export type InboundWhatsApp = {
  phoneNumberId: string;
  wamid: string;
  waId: string;
  profileName: string | null;
  sentAt: string;
  type: string;
  text: string | null;
  /** Id del botón o de la opción elegida, si contestó tocando. */
  replyId: string | null;
  media: InboundMedia | null;
  referral: z.infer<typeof Message>["referral"] | null;
};

export type StatusUpdate = {
  phoneNumberId: string;
  wamid: string;
  status: string;
  at: string;
  errorCode: number | null;
  errorTitle: string | null;
  pricingCategory: string | null;
};

function messageText(m: z.infer<typeof Message>): string | null {
  if (m.text) return m.text.body;
  if (m.button) return m.button.text;
  if (m.interactive?.button_reply) return m.interactive.button_reply.title;
  if (m.interactive?.list_reply) return m.interactive.list_reply.title;
  const caption = m.image?.caption ?? m.video?.caption ?? m.document?.caption;
  if (caption) return caption;
  if (m.location)
    return `Ubicación: ${m.location.name ?? ""} ${m.location.latitude},${m.location.longitude}`.trim();
  return null;
}

const replyId = (m: z.infer<typeof Message>): string | null =>
  m.interactive?.list_reply?.id ??
  m.interactive?.button_reply?.id ??
  m.button?.payload ??
  null;

function messageMedia(m: z.infer<typeof Message>): InboundMedia | null {
  const audio = m.audio ?? m.voice;
  if (audio)
    return {
      id: audio.id,
      mime: audio.mime_type ?? "audio/ogg",
      kind: "audio",
    };
  if (m.image)
    return {
      id: m.image.id,
      mime: m.image.mime_type ?? "image/jpeg",
      kind: "image",
    };
  if (m.video)
    return {
      id: m.video.id,
      mime: m.video.mime_type ?? "video/mp4",
      kind: "video",
    };
  if (m.document)
    return {
      id: m.document.id,
      mime: m.document.mime_type ?? "application/pdf",
      kind: "document",
    };
  if (m.sticker)
    return {
      id: m.sticker.id,
      mime: m.sticker.mime_type ?? "image/webp",
      kind: "sticker",
    };
  return null;
}

const toIso = (unixSeconds: string) =>
  new Date(Number(unixSeconds) * 1000).toISOString();

/** Lee el cuerpo. Lo que no entiende lo ignora (Meta suma tipos nuevos seguido). */
export function parseWebhook(body: unknown): {
  messages: InboundWhatsApp[];
  statuses: StatusUpdate[];
} {
  const parsed = Payload.safeParse(body);
  const messages: InboundWhatsApp[] = [];
  const statuses: StatusUpdate[] = [];
  if (!parsed.success || parsed.data.object !== "whatsapp_business_account")
    return { messages, statuses };
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const pid = change.value.metadata?.phone_number_id;
      if (!pid) continue;
      const names = new Map(
        (change.value.contacts ?? []).map((c) => [
          c.wa_id,
          c.profile?.name ?? null,
        ]),
      );
      for (const raw of change.value.messages ?? []) {
        const m = Message.safeParse(raw);
        if (!m.success) continue;
        messages.push({
          phoneNumberId: pid,
          wamid: m.data.id,
          waId: m.data.from,
          profileName: names.get(m.data.from) ?? null,
          sentAt: toIso(m.data.timestamp),
          type: m.data.type,
          text: messageText(m.data),
          replyId: replyId(m.data),
          media: messageMedia(m.data),
          referral: m.data.referral ?? null,
        });
      }
      for (const raw of change.value.statuses ?? []) {
        const s = Status.safeParse(raw);
        if (!s.success) continue;
        statuses.push({
          phoneNumberId: pid,
          wamid: s.data.id,
          status: s.data.status,
          at: toIso(s.data.timestamp),
          errorCode: s.data.errors?.[0]?.code ?? null,
          errorTitle: s.data.errors?.[0]?.title ?? null,
          pricingCategory: s.data.pricing?.category ?? null,
        });
      }
    }
  }
  return { messages, statuses };
}

/** Id para webhook_events: el de cada mensaje o estado (un mismo cuerpo puede traer varios). */
export function webhookEventId(body: unknown, rawBody: string): string {
  const { messages, statuses } = parseWebhook(body);
  const keys = [
    ...messages.map((m) => m.wamid),
    ...statuses.map((s) => `${s.wamid}:${s.status}`),
  ];
  if (keys.length) return keys.sort().join("|").slice(0, 500);
  return `raw:${createHmac("sha256", "fhos").update(rawBody).digest("hex")}`;
}
