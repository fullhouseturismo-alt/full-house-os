// Adaptador de mensajes de Instagram (API de Instagram con login de Instagram). Hasta que Meta
// apruebe el permiso de mensajes queda en modo simulado: INSTAGRAM_MODE=mock o integración con
// external_ids.mode = "mock". El webhook usa la misma firma que WhatsApp (app secret de Meta).
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export type InstagramIntegration = {
  id: string;
  org_id: string;
  external_ids: Json;
  secret_id: string | null;
};

function ids(i: InstagramIntegration): Record<string, string> {
  const raw = i.external_ids;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([, v]) => typeof v === "string"),
  ) as Record<string, string>;
}

export function isInstagramMock(i: InstagramIntegration) {
  return process.env.INSTAGRAM_MODE !== "live" || ids(i).mode === "mock";
}

export const sendInstagramText = (
  db: Db,
  i: InstagramIntegration,
  recipientId: string,
  text: string,
) => sendInstagram(db, i, recipientId, { text });

export const sendInstagramImage = (
  db: Db,
  i: InstagramIntegration,
  recipientId: string,
  url: string,
) =>
  sendInstagram(db, i, recipientId, {
    attachment: { type: "image", payload: { url } },
  });

async function sendInstagram(
  db: Db,
  i: InstagramIntegration,
  recipientId: string,
  message:
    | { text: string }
    | { attachment: { type: "image"; payload: { url: string } } },
): Promise<{ id: string }> {
  if (isInstagramMock(i)) return { id: `ig.simulado.${randomUUID()}` };
  const account = ids(i).ig_account_id;
  if (!account || !i.secret_id)
    throw new Error("La cuenta de Instagram no está conectada");
  const { data: token } = await db.rpc("read_secret", { p_id: i.secret_id });
  const res = await fetch(
    `https://graph.instagram.com/${process.env.META_GRAPH_VERSION ?? "v25.0"}/${account}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        recipient: { id: recipientId },
        message,
      }),
      signal: AbortSignal.timeout(15_000),
    },
  );
  const json = (await res.json().catch(() => ({}))) as {
    message_id?: string;
    error?: { message?: string };
  };
  if (!res.ok || !json.message_id)
    throw new Error(json.error?.message ?? `Instagram respondió ${res.status}`);
  return { id: json.message_id };
}

const Payload = z.object({
  object: z.literal("instagram"),
  entry: z.array(
    z.object({
      id: z.string(),
      messaging: z
        .array(
          z.object({
            sender: z.object({ id: z.string() }),
            recipient: z.object({ id: z.string() }),
            timestamp: z.number(),
            message: z
              .object({
                mid: z.string(),
                text: z.string().optional(),
                is_echo: z.boolean().optional(),
                attachments: z
                  .array(
                    z.object({
                      type: z.string(),
                      payload: z
                        .object({ url: z.string().optional() })
                        .optional(),
                    }),
                  )
                  .optional(),
              })
              .optional(),
          }),
        )
        .optional(),
    }),
  ),
});

export type InboundInstagram = {
  accountId: string;
  senderId: string;
  mid: string;
  text: string | null;
  sentAt: string;
};

export function parseInstagramWebhook(body: unknown): InboundInstagram[] {
  const parsed = Payload.safeParse(body);
  if (!parsed.success) return [];
  const out: InboundInstagram[] = [];
  for (const entry of parsed.data.entry) {
    for (const ev of entry.messaging ?? []) {
      if (!ev.message || ev.message.is_echo) continue;
      const attachment = ev.message.attachments?.[0];
      out.push({
        accountId: ev.recipient.id,
        senderId: ev.sender.id,
        mid: ev.message.mid,
        text: ev.message.text ?? (attachment ? `[${attachment.type}]` : null),
        sentAt: new Date(ev.timestamp).toISOString(),
      });
    }
  }
  return out;
}
