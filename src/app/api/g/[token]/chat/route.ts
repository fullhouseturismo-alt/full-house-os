// Chat con recepción del conserje. Público: se entra con el token de la estadía.
import * as Sentry from "@sentry/nextjs";
import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { detectGuestRequests } from "@/ai/concierge/detect";
import { loadGuestChat, sendGuestChat } from "@/domain/concierge/chat";
import { guestStay } from "@/lib/guest-link";
import { rateLimit } from "@/lib/rate-limit";

export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const no = (message: string, status: number) =>
  NextResponse.json({ message }, { status, headers });
const Body = z.object({
  id: z.uuid(),
  text: z.string().trim().min(1).max(1500),
});

export async function GET(
  _: NextRequest,
  { params }: RouteContext<"/api/g/[token]/chat">,
) {
  const { token } = await params;
  if (!rateLimit(`guest-chat:get:${token}`, 60, 60_000))
    return no("Demasiados pedidos.", 429);
  const s = await guestStay(token);
  if (!s) return no("No encontramos esa estadía.", 404);
  return NextResponse.json(
    { messages: await loadGuestChat(s.db, s.ref) },
    { headers },
  );
}

export async function POST(
  request: NextRequest,
  { params }: RouteContext<"/api/g/[token]/chat">,
) {
  const { token } = await params;
  if (!rateLimit(`guest-chat:post:${token}`, 15, 60_000))
    return no("Demasiados mensajes seguidos. Esperá un minuto.", 429);
  const raw = await request.text();
  if (raw.length > 8_000) return no("El mensaje es demasiado largo.", 413);
  let json: unknown = null;
  try {
    json = JSON.parse(raw);
  } catch {
    return no("No se pudo leer el mensaje.", 400);
  }
  const p = Body.safeParse(json);
  if (!p.success) return no("Escribí un mensaje.", 400);
  const s = await guestStay(token);
  if (!s) return no("No encontramos esa estadía.", 404);
  const { guestId } = s.ref;
  if (!s.open || !guestId) return no("Esta reserva ya no está activa.", 409);
  const r = await sendGuestChat(
    s.db,
    { ...s.ref, guestId },
    {
      id: p.data.id,
      text: p.data.text,
      isDemo: s.property.is_demo,
      name: s.reservation.guests?.display_name ?? null,
    },
  );
  if (!r.duplicate)
    after(() =>
      detectGuestRequests(s.db, r.conversationId).catch((err: unknown) =>
        Sentry.captureException(err, { tags: { area: "conserje" } }),
      ),
    );
  return NextResponse.json({ ok: true }, { headers });
}
