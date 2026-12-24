// Webhook de WhatsApp Cloud API. GET: verificación de Meta. POST: valida la firma, guarda el
// cuerpo crudo en webhook_events (si ya estaba, termina), responde 200 enseguida y procesa
// después de responder.
import { after, NextResponse, type NextRequest } from "next/server";
import {
  processStoredEvent,
  storeWebhookEvent,
} from "@/integrations/whatsapp/process";
import {
  verifySignature,
  webhookEventId,
} from "@/integrations/whatsapp/webhook";
import { createServiceClient } from "@/lib/supabase/service";
import { afterInbound } from "@/trigger/enqueue";
import type { Json } from "@/lib/supabase/database.types";

// El vendedor puede esperar hasta 30 segundos por mensaje antes de contestar.
export const maxDuration = 300;

export function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (
    p.get("hub.mode") === "subscribe" &&
    token &&
    p.get("hub.verify_token") === token
  ) {
    return new NextResponse(p.get("hub.challenge") ?? "", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }
  return new NextResponse("Token de verificación inválido", { status: 403 });
}

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 1_000_000)
    return NextResponse.json(
      { error: "Cuerpo demasiado grande" },
      { status: 413 },
    );
  const secret = process.env.META_APP_SECRET ?? "";
  if (
    !verifySignature(raw, request.headers.get("x-hub-signature-256"), secret)
  ) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const db = createServiceClient();
  const stored = await storeWebhookEvent(
    db,
    "whatsapp",
    webhookEventId(body, raw),
    body as NonNullable<Json>,
  );
  if (stored.duplicate) return NextResponse.json({ ok: true, duplicate: true });

  after(async () => {
    const result = await processStoredEvent(db, stored.id);
    if (result) await afterInbound(db, result);
  });
  return NextResponse.json({ ok: true });
}
