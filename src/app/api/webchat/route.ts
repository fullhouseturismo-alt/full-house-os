// Chat web del hotel (globito de /chat.js). POST: el visitante escribe y el mensaje entra a la
// bandeja como canal "webchat", con el visitante anónimo como hilo. GET: el globito pide las
// respuestas nuevas de su hilo. El hilo es el id anónimo del visitante (cookie de 90 días).
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { attachAnonymousEvents } from "@/domain/events/track";
import { ingestMessage } from "@/domain/messaging/inbound";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/service";
import { afterInbound } from "@/trigger/enqueue";
import {
  clientIp,
  corsHeaders,
  originAllowed,
  trackingDomains,
} from "@/lib/web-origin";

const METHODS = "GET, POST, OPTIONS";
const Slug = z.string().regex(/^[a-z0-9-]{2,80}$/);
const Aid = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
const Post = z.object({
  p: Slug,
  aid: Aid,
  id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  text: z.string().trim().min(1).max(2000),
  name: z.string().trim().max(120).optional(),
});
const CONSENT_TEXT =
  "Al escribir aceptás que usemos tus datos para responder tu consulta.";

type Db = ReturnType<typeof createServiceClient>;

async function propertyFor(db: Db, slug: string) {
  const { data } = await db
    .from("properties")
    .select("id, org_id, settings, is_demo")
    .eq("slug", slug)
    .maybeSingle();
  return data;
}

export function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(request.headers.get("origin"), METHODS),
  });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin, METHODS);
  const fail = (status: number, error: string) =>
    NextResponse.json({ error }, { status, headers });
  const ip = clientIp(request);
  if (!rateLimit(`webchat:post:${ip}`, 20, 60_000))
    return fail(429, "Demasiados mensajes, probá en un minuto");

  const text = await request.text();
  if (text.length > 8_000) return fail(413, "Mensaje demasiado largo");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail(400, "JSON inválido");
  }
  const parsed = Post.safeParse(json);
  if (!parsed.success) return fail(400, "Datos inválidos");
  const body = parsed.data;

  const db = createServiceClient();
  const property = await propertyFor(db, body.p);
  if (!property) return fail(404, "Alojamiento desconocido");
  if (!originAllowed(origin, request, trackingDomains(property.settings)))
    return fail(403, "Dominio no habilitado para este alojamiento");

  const result = await ingestMessage(db, {
    orgId: property.org_id,
    propertyId: property.id,
    isDemo: property.is_demo,
    channel: "webchat",
    threadId: body.aid,
    identifiers: { anonymous_id: body.aid },
    profileName: body.name || null,
    externalId: `wc:${body.aid}:${body.id}`,
    sentAt: new Date().toISOString(),
    text: body.text,
  });
  if (!result.duplicate) {
    const job = { conversationId: result.conversationId, messageId: result.messageId };
    after(() => afterInbound(db, { toTranscribe: [], toReply: [job] }));
    await attachAnonymousEvents(db, property.org_id, body.aid, result.guestId);
    if (result.conversationCreated) {
      await db.from("consents").insert({
        org_id: property.org_id,
        guest_id: result.guestId,
        kind: "data_processing",
        granted: true,
        source: "chat_web",
        text_shown: CONSENT_TEXT,
        ip: ip === "local" ? null : ip,
      });
    }
  }
  return NextResponse.json({ ok: true }, { headers });
}

export async function GET(request: NextRequest) {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin, METHODS);
  const fail = (status: number, error: string) =>
    NextResponse.json({ error }, { status, headers });
  const ip = clientIp(request);
  if (!rateLimit(`webchat:get:${ip}`, 90, 60_000))
    return fail(429, "Demasiados pedidos");

  const sp = request.nextUrl.searchParams;
  const slug = Slug.safeParse(sp.get("p"));
  const aid = Aid.safeParse(sp.get("aid"));
  if (!slug.success || !aid.success) return fail(400, "Datos inválidos");

  const db = createServiceClient();
  const property = await propertyFor(db, slug.data);
  if (!property) return fail(404, "Alojamiento desconocido");
  if (!originAllowed(origin, request, trackingDomains(property.settings)))
    return fail(403, "Dominio no habilitado para este alojamiento");

  const { data: conv } = await db
    .from("conversations")
    .select("id")
    .eq("org_id", property.org_id)
    .eq("property_id", property.id)
    .eq("channel", "webchat")
    .eq("external_thread_id", aid.data)
    .maybeSingle();
  if (!conv) return NextResponse.json({ messages: [] }, { headers });

  // Solo lo que el visitante tiene que ver: lo suyo y lo enviado (nunca borradores ni notas).
  const { data: rows } = await db
    .from("messages")
    .select("id, direction, sender_type, body, sent_at, draft_status")
    .eq("org_id", property.org_id)
    .eq("conversation_id", conv.id)
    .neq("sender_type", "system")
    .order("sent_at")
    .limit(200);
  const messages = (rows ?? [])
    .filter(
      (m) =>
        m.direction === "in" ||
        !m.draft_status ||
        m.draft_status === "approved" ||
        m.draft_status === "edited",
    )
    .map((m) => ({
      id: m.id,
      from: m.direction === "in" ? "guest" : "hotel",
      text: m.body ?? "",
      at: m.sent_at,
    }));
  return NextResponse.json(
    { messages },
    { headers: { ...headers, "Cache-Control": "no-store" } },
  );
}

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
