// Webhook de mensajes de Instagram. Misma verificación que WhatsApp (app secret de Meta).
// Queda listo para cuando Meta apruebe el permiso de mensajes; mientras, se prueba simulado.
import { after, NextResponse, type NextRequest } from "next/server";
import { afterInbound } from "@/trigger/enqueue";
import { processStoredInstagramEvent } from "@/integrations/instagram/process";
import { storeWebhookEvent } from "@/integrations/whatsapp/process";
import { verifySignature } from "@/integrations/whatsapp/webhook";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { createHash } from "node:crypto";

// El vendedor puede esperar hasta 30 segundos por mensaje antes de contestar.
export const maxDuration = 300;

export function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const token =
    process.env.INSTAGRAM_VERIFY_TOKEN || process.env.WHATSAPP_VERIFY_TOKEN;
  if (
    p.get("hub.mode") === "subscribe" &&
    token &&
    p.get("hub.verify_token") === token
  ) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200 });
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
  if (
    !verifySignature(
      raw,
      request.headers.get("x-hub-signature-256"),
      process.env.META_APP_SECRET ?? "",
    )
  ) {
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  }
  let body: NonNullable<Json>;
  try {
    body = JSON.parse(raw) as NonNullable<Json>;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const db = createServiceClient();
  const id = createHash("sha256").update(raw).digest("hex");
  const stored = await storeWebhookEvent(db, "instagram", id, body);
  if (stored.duplicate) return NextResponse.json({ ok: true, duplicate: true });
  after(async () => {
    const result = await processStoredInstagramEvent(db, stored.id);
    if (result) await afterInbound(db, result);
  });
  return NextResponse.json({ ok: true });
}
