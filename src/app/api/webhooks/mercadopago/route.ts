// Webhook de Mercado Pago (tópico "order" de Checkout Pro). Valida x-signature con el secreto del
// webhook (sin secreto: en dev avisa y sigue, en live rechaza), guarda la notificación en
// webhook_events (si ya estaba, termina), responde 200 enseguida y procesa después: consulta la
// orden a la API y corre el flujo de seña. Nunca confía en el cuerpo.
import * as Sentry from "@sentry/nextjs";
import { after, NextResponse, type NextRequest } from "next/server";
import { storeWebhookEvent } from "@/integrations/whatsapp/process";
import { mpMode } from "@/integrations/mercadopago";
import { verifyMercadoPagoSignature } from "@/integrations/mercadopago/signature";
import {
  notificationExternalId,
  notificationFrom,
} from "@/integrations/mercadopago/webhook";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { enqueueMercadoPagoEvent } from "@/trigger/mercadopago-event";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 64_000)
    return NextResponse.json(
      { error: "Cuerpo demasiado grande" },
      { status: 413 },
    );
  let body: unknown = null;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const n = notificationFrom(new URL(request.url), request.headers, body);

  const secret = process.env.MP_WEBHOOK_SECRET ?? "";
  if (secret) {
    const ok = verifyMercadoPagoSignature({
      xSignature: request.headers.get("x-signature"),
      xRequestId: request.headers.get("x-request-id"),
      dataId: n.dataId,
      secret,
    });
    if (!ok)
      return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  } else if (mpMode() === "live") {
    Sentry.captureMessage(
      "Webhook de Mercado Pago sin MP_WEBHOOK_SECRET en live",
      "error",
    );
    return NextResponse.json({ error: "Webhook sin secreto" }, { status: 401 });
  } else {
    console.warn(
      "[mercadopago] MP_WEBHOOK_SECRET vacío: firma sin validar (solo en desarrollo)",
    );
  }

  const db = createServiceClient();
  const stored = {
    query: n.query,
    request_id: n.request_id,
    body: n.body,
  };
  const saved = await storeWebhookEvent(
    db,
    "mercadopago",
    notificationExternalId(stored),
    stored as unknown as NonNullable<Json>,
  );
  if (saved.duplicate) return NextResponse.json({ ok: true, duplicate: true });

  after(() => enqueueMercadoPagoEvent(db, saved.id));
  return NextResponse.json({ ok: true });
}
