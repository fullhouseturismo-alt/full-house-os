// Recibe el check-in online. Público: se entra con el token de la reserva y con límite de intentos.
import { after, NextResponse, type NextRequest } from "next/server";
import { track } from "@/domain/events/track";
import { guestStay } from "@/lib/guest-link";
import { rateLimit } from "@/lib/rate-limit";
import { saveRegistration } from "@/lib/save-registration";
import { clientIp } from "@/lib/web-origin";

export const maxDuration = 60;
const no = (message: string, status: number) => NextResponse.json({ message }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest, { params }: RouteContext<"/api/g/[token]/checkin">) {
  const { token } = await params;
  if (!rateLimit(`checkin:${clientIp(request)}`, 20, 10 * 60_000)) return no("Demasiados intentos. Esperá unos minutos.", 429);
  if (Number(request.headers.get("content-length") ?? 0) > 5 * 1024 * 1024) return no("Las fotos pesan demasiado. Probá sin fotos.", 413);
  const s = await guestStay(token);
  if (!s) return no("No encontramos esa reserva.", 404);
  if (!s.open) return no("Esta reserva ya no está activa.", 409);
  if (s.completed) return no("El check-in ya estaba hecho. Si hay que corregir algo, avisá en recepción.", 409);
  const form = await request.formData().catch(() => null);
  if (!form) return no("No se pudo leer el formulario.", 400);
  const r = await saveRegistration(s.db, {
    reservation: s.reservation, settings: s.settings, form, via: "online", today: s.today, userId: null,
  });
  if (!r.ok) return no(r.message, 400);
  after(() =>
    track(s.db, {
      orgId: s.reservation.org_id,
      propertyId: s.reservation.property_id,
      guestId: s.reservation.guest_id,
      name: "checkin_online_completed",
      dedupKey: `checkin_online_completed:${s.reservation.id}`,
      source: "web",
      properties: { reservation_id: s.reservation.id },
    }),
  );
  return NextResponse.json({ ok: true });
}
