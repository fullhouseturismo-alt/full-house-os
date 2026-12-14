// Exportación iCal pública de una unidad: GET /api/ical/<token> (también acepta <token>.ics).
// Lo leen Airbnb, Booking y otras plataformas cada tantas horas para bloquear lo vendido acá.
// Sin login: el token es largo e imposible de adivinar y se puede rotar desde el panel. Solo
// fechas, sin datos de huéspedes. Caché corta para no servir disponibilidad vieja.
import { type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { loadIcalExport } from "@/domain/channels/ical-export";
import { buildIcal } from "@/integrations/ical/generator";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";

function notFound() {
  return new Response("No encontrado", {
    status: 404,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token: raw } = await params;
  const token = raw.replace(/\.ics$/i, "").toLowerCase();
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "sin-ip";
  if (!rateLimit(`ical:${ip}`, 120, 60_000))
    return new Response("Demasiados pedidos", {
      status: 429,
      headers: { "retry-after": "60" },
    });

  try {
    const exp = await loadIcalExport(createServiceClient(), token);
    if (!exp) return notFound();
    const body = buildIcal(exp.events, { calendarName: "Disponibilidad" });
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "text/calendar; charset=utf-8",
        "content-disposition": 'inline; filename="disponibilidad.ics"',
        "cache-control": "public, max-age=60, s-maxage=60",
        "x-robots-tag": "noindex, nofollow",
      },
    });
  } catch (err) {
    Sentry.captureException(err, { tags: { area: "ical-export" } });
    return new Response("Error", {
      status: 500,
      headers: { "cache-control": "no-store" },
    });
  }
}
