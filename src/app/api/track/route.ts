// Recibe los eventos del script /t.js de la web del hotel: visitas, clics en WhatsApp y
// formularios. Valida, respeta los dominios permitidos de cada alojamiento, limita la
// frecuencia y escribe con la clave secreta filtrando siempre por org_id.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  attachAnonymousEvents,
  track,
  WEB_EVENT_NAMES,
  type ClickIds,
  type TrackInput,
  type Utm,
} from "@/domain/events/track";
import { normalizeEmail, normalizePhone } from "@/domain/identity/normalize";
import { resolveGuest } from "@/domain/identity/resolve";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceClient } from "@/lib/supabase/service";

const str = (max: number) => z.string().trim().max(max).optional();

const Body = z.object({
  p: z.string().regex(/^[a-z0-9-]{2,80}$/),
  aid: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  utm: z
    .object({
      utm_source: str(200),
      utm_medium: str(200),
      utm_campaign: str(200),
      utm_content: str(200),
      utm_term: str(200),
    })
    .partial()
    .optional(),
  clk: z
    .object({
      fbclid: str(500),
      gclid: str(500),
      ttclid: str(500),
      fbp: str(200),
      fbc: str(600),
      ga: str(100),
    })
    .partial()
    .optional(),
  rc: z
    .string()
    .regex(/^[A-Z0-9]{4,8}$/)
    .optional(),
  e: z
    .array(
      z.object({
        n: z.enum(WEB_EVENT_NAMES),
        id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
        url: z.string().max(2000).optional(),
        ref: z.string().max(2000).optional(),
        props: z
          .record(
            z.string().max(40),
            z.union([z.string().max(300), z.number(), z.boolean()]),
          )
          .optional(),
      }),
    )
    .min(1)
    .max(20),
  who: z
    .object({
      name: str(120),
      phone: str(40),
      email: str(200),
      marketing_email: z.boolean().optional(),
      consent_text: str(300),
    })
    .optional(),
});

function corsHeaders(origin: string | null): Record<string, string> {
  return origin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
      }
    : {};
}

/** El propio dominio de la app (para /demo-web) y los dominios cargados en el alojamiento. */
function originAllowed(
  origin: string | null,
  request: NextRequest,
  domains: string[],
): boolean {
  if (!origin) return true; // sendBeacon desde la misma página puede no mandar Origin
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (host === request.nextUrl.hostname) return true;
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

export function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: corsHeaders(request.headers.get("origin")),
  });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const headers = corsHeaders(origin);
  const fail = (status: number, error: string) =>
    NextResponse.json({ error }, { status, headers });

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimit(`track:${ip}`, 120, 60_000))
    return fail(429, "Demasiados eventos, probá en un minuto");

  const text = await request.text();
  if (text.length > 16_000) return fail(413, "Pedido demasiado grande");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return fail(400, "JSON inválido");
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return fail(400, "Datos inválidos");
  const body = parsed.data;

  const db = createServiceClient();
  const { data: property } = await db
    .from("properties")
    .select("id, org_id, settings, is_demo")
    .eq("slug", body.p)
    .maybeSingle();
  if (!property) return fail(404, "Alojamiento desconocido");
  const settings = (property.settings ?? {}) as { tracking_domains?: unknown };
  const domains = Array.isArray(settings.tracking_domains)
    ? settings.tracking_domains.filter(
        (d): d is string => typeof d === "string",
      )
    : [];
  if (!originAllowed(origin, request, domains))
    return fail(403, "Dominio no habilitado para este alojamiento");

  const orgId = property.org_id;
  const clickIds: ClickIds = { ...body.clk };
  const utm: Utm = { ...body.utm };

  // ¿Quién es? Con formulario se resuelve la ficha; si no, se busca por el visitante anónimo.
  let guestId: string | null = null;
  const phone = normalizePhone(body.who?.phone);
  const email = normalizeEmail(body.who?.email);
  if (body.who && (phone || email)) {
    const [firstName, ...rest] = (body.who.name ?? "")
      .split(/\s+/)
      .filter(Boolean);
    const result = await resolveGuest(
      db,
      orgId,
      {
        phone,
        email,
        anonymous_id: body.aid,
        fbclid: clickIds.fbclid,
        gclid: clickIds.gclid,
        ttclid: clickIds.ttclid,
        fbp: clickIds.fbp,
        fbc: clickIds.fbc,
        ga_client_id: clickIds.ga,
      },
      {
        firstName: firstName ?? null,
        lastName: rest.join(" ") || null,
        isDemo: property.is_demo,
      },
    );
    guestId = result.guestId;
    await attachAnonymousEvents(db, orgId, body.aid, guestId);
    const consentText =
      body.who.consent_text ??
      "Acepto que usen mis datos para responder mi consulta.";
    const consents = [
      {
        org_id: orgId,
        guest_id: guestId,
        kind: "data_processing",
        granted: true,
        source: "formulario_web",
        text_shown: consentText,
        ip,
      },
    ];
    // Nunca premarcado: solo se guarda si la persona tildó la casilla.
    if (body.who.marketing_email && email) {
      consents.push({
        org_id: orgId,
        guest_id: guestId,
        kind: "marketing_email",
        granted: true,
        source: "formulario_web",
        text_shown: "Quiero recibir novedades y propuestas por email.",
        ip,
      });
    }
    await db
      .from("consents")
      .insert(
        consents.map((c) => ({ ...c, ip: c.ip === "local" ? null : c.ip })),
      );
  } else {
    const { data: known } = await db
      .from("guest_identities")
      .select("guest_id")
      .eq("org_id", orgId)
      .eq("kind", "anonymous_id")
      .eq("value", body.aid)
      .maybeSingle();
    guestId = known?.guest_id ?? null;
  }

  const events: TrackInput[] = body.e.map((e) => ({
    orgId,
    propertyId: property.id,
    name: e.n,
    dedupKey: `web:${e.id}`,
    source: "web",
    channel: "web",
    guestId,
    anonymousId: body.aid,
    utm,
    clickIds,
    properties: {
      url: e.url,
      referrer: e.ref,
      ref_code: e.n === "whatsapp_click" ? body.rc : undefined,
      ...e.props,
    },
  }));
  await track(db, events);

  if (body.rc && body.e.some((e) => e.n === "whatsapp_click")) {
    await db
      .from("tracking_refs")
      .upsert(
        {
          org_id: orgId,
          property_id: property.id,
          code: body.rc,
          anonymous_id: body.aid,
          utm,
          click_ids: clickIds,
        },
        { onConflict: "org_id,code", ignoreDuplicates: true },
      );
  }

  return NextResponse.json(
    { ok: true, guest: Boolean(guestId) },
    { status: 200, headers },
  );
}
