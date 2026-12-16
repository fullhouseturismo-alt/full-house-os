"use server";
// Acciones públicas de la web de reservas (sin login). Todo se valida de nuevo en el servidor: el
// precio, la disponibilidad y los extras nunca salen de lo que manda el navegador.
import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { loadWebProperty } from "@/domain/booking-engine/property";
import { readSearch, stayRequest } from "@/domain/booking-engine/params";
import { startWebBooking } from "@/domain/booking-engine/start";
import { TEXTS } from "@/domain/booking-engine/texts";
import { track } from "@/domain/events/track";
import { settleDeposit } from "@/domain/pms/deposit";
import { HOLD_MINUTES, holdForQuote, tooManyHolds } from "@/domain/pms/hold";
import { cancelFollowups } from "@/domain/sales/followups";
import { depositNotices } from "@/integrations/deposit-notices";
import {
  appUrl,
  createDepositLink,
  isMercadoPagoMock,
} from "@/integrations/mercadopago/checkout";
import { HOLD_COOKIE, ownQuoteId } from "@/lib/web-hold";
import { rateLimit } from "@/lib/rate-limit";
import { createServiceReader } from "@/lib/supabase/server";

export type StartState = {
  error: string;
  attempt: number;
  values: Record<string, string>;
} | null;

const str = (max: number) => z.string().max(max).optional().catch(undefined);
const Visit = z
  .object({
    aid: z
      .string()
      .regex(/^[A-Za-z0-9-]{8,64}$/)
      .optional()
      .catch(undefined),
    url: str(1000),
    utm: z
      .object({
        utm_source: str(200),
        utm_medium: str(200),
        utm_campaign: str(200),
        utm_content: str(200),
        utm_term: str(200),
      })
      .catch({}),
    clk: z
      .object({
        fbclid: str(500),
        gclid: str(500),
        ttclid: str(500),
        fbp: str(200),
        fbc: str(600),
        ga: str(100),
      })
      .catch({}),
  })
  .catch({ utm: {}, clk: {} });

function parseVisit(raw: string) {
  try {
    return Visit.parse(JSON.parse(raw.slice(0, 6000)));
  } catch {
    return Visit.parse({});
  }
}

/** Con la fecha ya guardada: este navegador la recuerda y se pide el link, que vence a la misma hora. */
async function afterHold(
  db: Awaited<ReturnType<typeof createServiceReader>>,
  quoteId: string,
) {
  (await cookies()).set(HOLD_COOKIE, quoteId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: HOLD_MINUTES * 60,
  });
  if (!isMercadoPagoMock())
    await createDepositLink(db, quoteId).catch((err: unknown) =>
      Sentry.captureException(err),
    );
}

export async function startBookingAction(
  prev: StartState,
  fd: FormData,
): Promise<StartState> {
  const get = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  const db = await createServiceReader();
  let readFailed = false;
  const property = await loadWebProperty(db, get("slug")).catch(() => {
    // Ya quedó en Sentry. Se avisa en el formulario, sin perder lo cargado.
    readFailed = true;
    return null;
  });
  const search = readSearch(
    {
      in: get("in"),
      out: get("out"),
      adults: get("adults"),
      ages: get("ages"),
      lang: get("lang"),
    },
    property?.today ?? "9999-12-31",
  );
  const errors = TEXTS[search.lang].errors;
  const fail = (key: keyof typeof errors): StartState => ({
    error: errors[key],
    attempt: (prev?.attempt ?? 0) + 1,
    values: Object.fromEntries(
      [...fd.entries()].flatMap(([k, v]) =>
        typeof v === "string" && !k.startsWith("$") ? [[k, v]] : [],
      ),
    ),
  });
  if (readFailed) return fail("server");
  const stay = stayRequest(search);
  const ids = z
    .object({ type: z.uuid(), plan: z.uuid() })
    .safeParse({ type: get("type"), plan: get("plan") });
  if (!property || !stay || !ids.success || get("website"))
    return fail("invalid");

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  if (!rateLimit(`booking:${ip ?? "local"}:${property.id}`, 20, 10 * 60_000))
    return fail("busy");
  const visit = parseVisit(get("visit"));

  let quoteId: string;
  try {
    const r = await startWebBooking(db, {
      property,
      lang: search.lang,
      stay,
      unitTypeId: ids.data.type,
      ratePlanId: ids.data.plan,
      extras: [...fd.keys()]
        .filter((k) => k.startsWith("extra-"))
        .map((k) => ({ offerId: k.slice(6), quantity: Number(get(k)) }))
        .filter((e) => e.quantity > 0),
      guest: {
        firstName: get("firstName"),
        lastName: get("lastName"),
        email: get("email"),
        phone: get("phone"),
        comment: get("comment"),
      },
      consents: {
        email: fd.get("consentEmail") === "on",
        whatsapp: fd.get("consentWhatsapp") === "on",
      },
      attribution: {
        anonymousId: visit.aid,
        utm: visit.utm,
        clickIds: visit.clk,
        pageUrl: visit.url,
        userAgent: h.get("user-agent"),
        ip,
      },
      previousQuoteId: await ownQuoteId(),
    });
    if (!r.ok) return fail(r.error);
    quoteId = r.quoteId;
    await afterHold(db, quoteId);
  } catch (err) {
    Sentry.captureException(err);
    console.error("reserva web", err);
    return fail("server");
  }
  redirect(
    `/r/${property.slug}/reserva/${quoteId}${search.lang === "es" ? "" : `?lang=${search.lang}`}`,
  );
}

/** Cotización hecha en la web, o null. El id es la llave: nadie lo puede adivinar. */
async function webQuote(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("quoteId"));
  if (!id.success) return null;
  const db = await createServiceReader();
  const { data } = await db
    .from("quotes")
    .select(
      "id, org_id, property_id, guest_id, deposit_cents, currency, status, valid_until, properties(slug)",
    )
    .eq("id", id.data)
    .eq("created_by_type", "web")
    .maybeSingle();
  return data?.properties
    ? { db, q: data, path: `/r/${data.properties.slug}/reserva/${data.id}` }
    : null;
}

/** Vuelve a guardar la fecha de una reserva que quedó sin pagar, si todavía hay lugar. */
export async function holdAgainAction(fd: FormData): Promise<void> {
  const w = await webQuote(fd);
  if (!w) return;
  const ip =
    (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const previous = await ownQuoteId();
  const limited =
    !rateLimit(`hold:${ip ?? "local"}:${w.q.property_id}`, 20, 10 * 60_000) ||
    (await tooManyHolds(w.db, w.q.property_id, ip, previous));
  const r = limited
    ? ({ ok: false, error: "demasiados_intentos" } as const)
    : await holdForQuote(w.db, w.q.id, previous);
  if (r.ok) await afterHold(w.db, w.q.id);
  // Si ya no hay lugar, la misma página lo explica.
  redirect(
    !r.ok && r.error === "demasiados_intentos"
      ? `${w.path}?estado=limite`
      : w.path,
  );
}

/** Pago de prueba: corre el mismo camino que el aviso real de Mercado Pago. */
export async function simulateWebDepositAction(fd: FormData): Promise<void> {
  if (!isMercadoPagoMock()) return;
  const w = await webQuote(fd);
  if (!w || w.q.status !== "sent") return;
  if (w.q.valid_until && new Date(w.q.valid_until) < new Date()) return;
  await settleDeposit(
    w.db,
    {
      quoteId: w.q.id,
      provider: "mercadopago",
      providerPaymentId: `mock-${w.q.id}`,
      amountCents: Number(w.q.deposit_cents),
      currency: w.q.currency === "USD" ? "USD" : "ARS",
      methodDetail: "pago de prueba",
      simulated: true,
      appBaseUrl: appUrl(),
    },
    depositNotices(w.db),
  );
  revalidatePath(w.path);
}

/** Baja de emails pedida desde la reserva o desde el recordatorio. */
export async function stopRemindersAction(fd: FormData): Promise<void> {
  const w = await webQuote(fd);
  if (!w?.q.guest_id) return;
  const { db, q } = w;
  const { data: already } = await db
    .from("suppressions")
    .select("id")
    .eq("guest_id", w.q.guest_id)
    .eq("channel", "email")
    .limit(1);
  if (!already?.length) {
    const { error } = await db.from("suppressions").insert({
      org_id: q.org_id,
      guest_id: w.q.guest_id,
      channel: "email",
      reason: "unsubscribe",
    });
    if (error) throw new Error(`baja: ${error.message}`);
  }
  await cancelFollowups(db, { quoteId: q.id, reason: "opted_out" });
  await track(db, {
    orgId: q.org_id,
    propertyId: q.property_id,
    guestId: q.guest_id,
    name: "opt_out",
    dedupKey: `opt_out:web:${q.id}`,
    source: "web",
    channel: "email",
    confidence: "verified",
    properties: { quote_id: q.id, how: "link" },
  });
  redirect(`${w.path}?baja=ok`);
}
