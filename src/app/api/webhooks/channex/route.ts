// Webhook de Channex (reservas nuevas, modificadas y canceladas). Valida la autenticidad sobre el
// cuerpo crudo con CHANNEX_WEBHOOK_SECRET (firma HMAC de Channex o encabezado secreto propio; sin
// secreto: en live rechaza, en mock o staging avisa y sigue), guarda el aviso en webhook_events
// (si ya estaba, termina), responde 200 enseguida y procesa después: pide la revisión a la API,
// la aplica por el candado y recién ahí confirma la recepción a Channex.
import * as Sentry from "@sentry/nextjs";
import { after, NextResponse, type NextRequest } from "next/server";
import { channexMode } from "@/integrations/channex";
import { verifyChannexRequest } from "@/integrations/channex/signature";
import {
  externalIdFor,
  PROVIDER,
  storedFromWebhook,
} from "@/integrations/channex/webhook";
import { storeWebhookEvent } from "@/integrations/whatsapp/process";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { enqueueChannexEvent } from "@/trigger/channex-bookings";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const raw = await request.text();
  if (raw.length > 256_000)
    return NextResponse.json(
      { error: "Cuerpo demasiado grande" },
      { status: 413 },
    );

  const secret = process.env.CHANNEX_WEBHOOK_SECRET ?? "";
  if (secret) {
    const check = verifyChannexRequest({
      secret,
      rawBody: raw,
      headers: request.headers,
    });
    if (!check.ok)
      return NextResponse.json({ error: "Firma inválida" }, { status: 401 });
  } else if (channexMode() === "live") {
    Sentry.captureMessage(
      "Webhook de Channex sin CHANNEX_WEBHOOK_SECRET en live",
      "error",
    );
    return NextResponse.json({ error: "Webhook sin secreto" }, { status: 401 });
  } else {
    console.warn(
      "[channex] CHANNEX_WEBHOOK_SECRET vacío: aviso sin validar (solo en desarrollo)",
    );
  }

  let body: unknown;
  try {
    body = raw ? JSON.parse(raw) : null;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }
  const stored = storedFromWebhook(body);
  if (!stored)
    return NextResponse.json({ error: "Aviso desconocido" }, { status: 400 });

  const db = createServiceClient();
  const saved = await storeWebhookEvent(
    db,
    PROVIDER,
    externalIdFor(stored),
    stored as unknown as NonNullable<Json>,
  );
  if (saved.duplicate) return NextResponse.json({ ok: true, duplicate: true });

  after(() => enqueueChannexEvent(db, saved.id));
  return NextResponse.json({ ok: true });
}
