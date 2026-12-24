// Arranque de una reserva web: valida lo elegido contra el cotizador, resuelve la ficha del huésped,
// guarda consentimientos, crea la oportunidad y la cotización y deja programado un solo recordatorio.
// La fecha queda guardada 15 minutos para pagar la seña; si no paga, se libera sola.
import type { SupabaseClient } from "@supabase/supabase-js";
import { createQuote, previewQuote } from "@/domain/booking/load";
import type { StayRequest } from "@/domain/booking/stay";
import { enqueueConversions } from "@/domain/conversions/enqueue";
import {
  attachAnonymousEvents,
  track,
  type ClickIds,
  type Utm,
} from "@/domain/events/track";
import { normalizeEmail, normalizePhone } from "@/domain/identity/normalize";
import { addIdentities, resolveGuest } from "@/domain/identity/resolve";
import { holdForQuote, tooManyHolds } from "@/domain/pms/hold";
import { cancelFollowups } from "@/domain/sales/followups";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { WebProperty } from "./property";
import { loadWebOffers, WEB_CHANNEL } from "./search";
import type { Lang } from "./settings";
import { TEXTS } from "./texts";

type Db = SupabaseClient<Database>;
export const REMINDER_HOURS = 2;

export type Attribution = {
  anonymousId?: string | null;
  utm?: Utm;
  clickIds?: ClickIds;
  pageUrl?: string | null;
  userAgent?: string | null;
  ip?: string | null;
};

export type StartInput = {
  property: WebProperty;
  lang: Lang;
  stay: StayRequest;
  unitTypeId: string;
  ratePlanId: string;
  extras: { offerId: string; quantity: number }[];
  guest: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    comment?: string;
  };
  consents: { email: boolean; whatsapp: boolean; ads?: boolean };
  attribution: Attribution;
  /** Reserva que esta misma persona dejó a medias: se suelta esa fecha y se guarda la nueva. */
  previousQuoteId?: string | null;
  now?: Date;
};

export type StartError =
  | "name"
  | "email"
  | "phone"
  | "unavailable"
  | "unverified"
  | "invalid"
  | "busy";
export type StartResult =
  { ok: true; quoteId: string } | { ok: false; error: StartError };

/** Extra guardado en quotes.extras. */
export type WebExtra = {
  offer_id: string;
  name: string;
  quantity: number;
  unit_price_cents: number;
  /** Se cobró con la seña. Queda fijo acá: si el hotel cambia el extra después, esta reserva no cambia. */
  with_deposit: boolean;
  impression_id: string | null;
};

async function webOpportunity(
  db: Db,
  i: StartInput,
  guestId: string,
  valueCents: number,
  now: Date,
) {
  const iso = now.toISOString();
  const patch = {
    check_in: i.stay.checkIn,
    check_out: i.stay.checkOut,
    adults: i.stay.adults,
    children: i.stay.children,
    children_ages: i.stay.childrenAges ?? [],
    unit_type_id: i.unitTypeId,
    estimated_value_cents: valueCents,
    stage: "quoted" as const,
  };
  // Si la misma persona vuelve a empezar, sigue siendo la misma venta.
  const { data: open } = await db
    .from("opportunities")
    .select("id")
    .eq("property_id", i.property.id)
    .eq("guest_id", guestId)
    .is("conversation_id", null)
    .in("stage", ["new", "qualified", "quoted", "deposit_pending"])
    .gte("created_at", new Date(now.getTime() - 30 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (open) {
    const { error } = await db
      .from("opportunities")
      .update(patch)
      .eq("id", open.id);
    if (error) throw new Error(`oportunidad: ${error.message}`);
    return open.id;
  }
  const { data, error } = await db
    .from("opportunities")
    .insert({
      ...patch,
      org_id: i.property.orgId,
      property_id: i.property.id,
      guest_id: guestId,
      qualified_at: iso,
      quoted_at: iso,
      is_demo: i.property.isDemo,
    })
    .select("id")
    .single();
  if (error) throw new Error(`oportunidad: ${error.message}`);
  return data.id;
}

export async function startWebBooking(
  db: Db,
  i: StartInput,
): Promise<StartResult> {
  const now = i.now ?? new Date();
  const p = i.property;
  const base = { org_id: p.orgId, property_id: p.id };
  const firstName = i.guest.firstName.trim().slice(0, 80);
  const lastName = i.guest.lastName.trim().slice(0, 80);
  const email = normalizeEmail(i.guest.email.slice(0, 200));
  const phone = normalizePhone(i.guest.phone.slice(0, 40));
  if (!firstName || !lastName) return { ok: false, error: "name" };
  if (!email) return { ok: false, error: "email" };
  if (!phone) return { ok: false, error: "phone" };

  const stay = {
    ...i.stay,
    propertyId: p.id,
    unitTypeId: i.unitTypeId,
    ratePlanId: i.ratePlanId,
    channel: WEB_CHANNEL,
    today: p.today,
    now,
    holdQuoteId: i.previousQuoteId,
  };
  const a = i.attribution;
  const ip = a.ip && /^[0-9a-fA-F.:]{3,45}$/.test(a.ip) ? a.ip : null;
  if (await tooManyHolds(db, p.id, ip, i.previousQuoteId))
    return { ok: false, error: "busy" };
  const [preview, offers] = await Promise.all([
    previewQuote(db, stay),
    loadWebOffers(db, p.id, p.currency, stay.checkIn),
  ]);
  if (!preview.ok)
    return {
      ok: false,
      error: preview.reason.startsWith("unknown") ? "invalid" : "unavailable",
    };
  if (!preview.verified) return { ok: false, error: "unverified" };
  if (preview.depositCents <= 0) return { ok: false, error: "invalid" };
  const chosen = i.extras.map((e) => ({
    ...e,
    offer: offers.find((o) => o.id === e.offerId),
  }));
  if (
    chosen.some(
      (e) =>
        !e.offer ||
        !Number.isInteger(e.quantity) ||
        e.quantity < 1 ||
        e.quantity > 10,
    )
  )
    return { ok: false, error: "invalid" };

  const { guestId, created } = await resolveGuest(
    db,
    p.orgId,
    { email, phone },
    { firstName, lastName, isDemo: p.isDemo },
  );
  // La visita se suma a la ficha, pero no decide de quién es: un celular lo puede usar más de uno.
  await addIdentities(db, p.orgId, guestId, {
    anonymous_id: a.anonymousId,
    fbclid: a.clickIds?.fbclid,
    gclid: a.clickIds?.gclid,
    ttclid: a.clickIds?.ttclid,
    fbp: a.clickIds?.fbp,
    fbc: a.clickIds?.fbc,
    ga_client_id: a.clickIds?.ga,
  });
  if (a.anonymousId)
    await attachAnonymousEvents(db, p.orgId, a.anonymousId, guestId);
  const { data: g } = await db
    .from("guests")
    .select("first_name, last_name")
    .eq("id", guestId)
    .single();
  if (created)
    await db.from("guests").update({ language: i.lang }).eq("id", guestId);

  const t = TEXTS[i.lang];
  const consent = (kind: string, text: string) => ({
    org_id: p.orgId,
    guest_id: guestId,
    kind,
    granted: true,
    source: "motor_reservas",
    text_shown: text,
    ip,
  });
  const granted = [
    consent("data_processing", t.dataText(p.name)),
    ...(i.consents.email
      ? [consent("marketing_email", t.consentEmail(p.name))]
      : []),
    ...(i.consents.whatsapp
      ? [consent("marketing_whatsapp", t.consentWhatsapp(p.name))]
      : []),
    ...(i.consents.ads ? [consent("retargeting", t.consentAds(p.name))] : []),
  ];
  const { error: consentError } = await db.from("consents").insert(granted);
  if (consentError) throw new Error(`consentimientos: ${consentError.message}`);

  // Lo que la recepción tiene que ver en la reserva.
  const fullName = `${firstName} ${lastName}`;
  const known = [g?.first_name, g?.last_name].filter(Boolean).join(" ");
  const requests = [
    p.engine.benefit && `Beneficio por reservar directo: ${p.engine.benefit}`,
    known.toLowerCase() !== fullName.toLowerCase() &&
      `Reservó por la web: ${fullName}`,
    i.guest.comment?.trim() &&
      `Comentario: ${i.guest.comment.trim().slice(0, 500)}`,
  ].filter(Boolean);

  const { data: shown, error: shownError } = offers.length
    ? await db
        .from("offer_impressions")
        .insert(
          offers.map((o) => ({
            ...base,
            offer_id: o.id,
            guest_id: guestId,
            window: o.window,
            channel: "web",
          })),
        )
        .select("id, offer_id")
    : { data: [], error: null };
  if (shownError) throw new Error(`extras: ${shownError.message}`);
  const extras: WebExtra[] = chosen.map((e) => ({
    offer_id: e.offerId,
    name: e.offer!.name,
    quantity: e.quantity,
    unit_price_cents: e.offer!.priceCents,
    with_deposit: e.offer!.withDeposit,
    impression_id: shown?.find((s) => s.offer_id === e.offerId)?.id ?? null,
  }));

  const cents = (list: WebExtra[]) =>
    list.reduce((s, e) => s + e.quantity * e.unit_price_cents, 0);
  const totalCents = preview.totalCents + cents(extras);
  const opportunityId = await webOpportunity(db, i, guestId, totalCents, now);
  const q = await createQuote(db, {
    ...stay,
    orgId: p.orgId,
    currency: p.currency,
    guestId,
    opportunityId,
    createdByType: "web",
    web: {
      language: i.lang,
      extras: extras as unknown as NonNullable<Json>,
      depositExtrasCents: cents(extras.filter((e) => e.with_deposit)),
      attribution: {
        anonymous_id: a.anonymousId ?? null,
        utm: a.utm ?? {},
        click_ids: a.clickIds ?? {},
        page_url: a.pageUrl?.slice(0, 1000) ?? null,
        user_agent: a.userAgent?.slice(0, 400) ?? null,
        ip,
      },
      items: {
        contact: { email, first_name: firstName },
        direct_benefit: p.engine.benefit || null,
        special_requests: requests.join("\n") || null,
      },
    },
  });
  if (!q.ok) return { ok: false, error: "unavailable" };
  const held = await holdForQuote(db, q.quoteId, i.previousQuoteId);
  if (!held.ok) {
    // Otra persona se quedó con el lugar en este segundo: esta cotización no sirve para nada.
    await db.from("quotes").update({ status: "expired" }).eq("id", q.quoteId);
    return { ok: false, error: "unavailable" };
  }

  // Si ya había empezado otra, el recordatorio es uno solo: el de la última.
  const { data: previous } = await db
    .from("quote_followups")
    .select("quote_id")
    .eq("property_id", p.id)
    .eq("guest_id", guestId)
    .eq("step", "web_2h")
    .eq("status", "scheduled");
  for (const f of previous ?? [])
    if (f.quote_id) await cancelFollowups(db, { quoteId: f.quote_id, reason: "replaced" });
  const { error: followupError } = await db.from("quote_followups").insert({
    ...base,
    quote_id: q.quoteId,
    opportunity_id: opportunityId,
    guest_id: guestId,
    step: "web_2h",
    status: "scheduled",
    due_at: new Date(now.getTime() + REMINDER_HOURS * 3_600_000).toISOString(),
    is_demo: p.isDemo,
  });
  if (followupError) throw new Error(`recordatorio: ${followupError.message}`);

  const eventId = `booking_started:${q.quoteId}`;
  await track(db, {
    orgId: p.orgId,
    propertyId: p.id,
    guestId,
    anonymousId: a.anonymousId,
    name: "booking_started",
    dedupKey: eventId,
    source: "web",
    channel: "web",
    occurredAt: now.toISOString(),
    utm: a.utm,
    clickIds: a.clickIds,
    valueCents: totalCents,
    currency: p.currency,
    properties: {
      quote_id: q.quoteId,
      opportunity_id: opportunityId,
      language: i.lang,
    },
  });
  // Hacia las plataformas, con la misma clave que el píxel de la página.
  await enqueueConversions(db, {
    event: "booking_started",
    orgId: p.orgId,
    propertyId: p.id,
    sourceId: q.quoteId,
    quoteId: q.quoteId,
    opportunityId,
    guestId,
    valueCents: totalCents,
    currency: p.currency,
    occurredAt: now,
  });
  return { ok: true, quoteId: q.quoteId };
}
