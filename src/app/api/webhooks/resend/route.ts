// Webhook de Resend. Valida la firma sobre el cuerpo crudo, guarda el aviso en webhook_events (si ya
// estaba, termina), responde 200 enseguida y procesa después. Sin secreto cargado no acepta nada.
import * as Sentry from "@sentry/nextjs";
import { after, NextResponse, type NextRequest } from "next/server";
import { isResendLive } from "@/integrations/resend";
import { verifyResend } from "@/integrations/resend/signature";
import {
  processStoredResendEvent,
  PROVIDER,
} from "@/integrations/resend/webhook";
import { storeWebhookEvent } from "@/integrations/whatsapp/process";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 256_000)
    return NextResponse.json(
      { error: "Cuerpo demasiado grande" },
      { status: 413 },
    );
  const secret = process.env.RESEND_WEBHOOK_SECRET ?? "";
  if (!secret) {
    if (isResendLive())
      Sentry.captureMessage(
        "Webhook de Resend sin RESEND_WEBHOOK_SECRET en live",
        "error",
      );
    return NextResponse.json({ error: "Webhook sin secreto" }, { status: 401 });
  }
  if (!verifyResend({ secret, rawBody: raw, headers: request.headers }))
    return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const db = createServiceClient();
  const saved = await storeWebhookEvent(
    db,
    PROVIDER,
    request.headers.get("svix-id")!,
    body as NonNullable<Json>,
  );
  if (saved.duplicate) return NextResponse.json({ ok: true, duplicate: true });
  // Si falla, lo vuelve a intentar la tarea reprocess-webhooks.
  after(async () => {
    try {
      await processStoredResendEvent(db, saved.id);
    } catch (err) {
      Sentry.captureException(err, { tags: { area: "email" } });
    }
  });
  return NextResponse.json({ ok: true });
}
