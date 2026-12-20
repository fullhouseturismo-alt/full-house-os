// Segundo paso de la reserva web: extras opcionales, datos del huésped y resumen con la seña.
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { z } from "zod";
import { previewQuote } from "@/domain/booking/load";
import {
  readSearch,
  searchQuery,
  stayRequest,
  type RawParams,
} from "@/domain/booking-engine/params";
import { loadWebOffers, WEB_CHANNEL } from "@/domain/booking-engine/search";
import { hotelText } from "@/domain/booking-engine/settings";
import { dayText, TEXTS } from "@/domain/booking-engine/texts";
import { createServiceReader } from "@/lib/supabase/server";
import { ownQuoteId } from "@/lib/web-hold";
import { GuestStep } from "../client";
import {
  Benefit,
  getWebProperty,
  Notice,
  primaryButton,
  Shell,
} from "../shared";

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/r/[slug]/datos">): Promise<Metadata> {
  const p = await getWebProperty((await params).slug);
  const { lang } = readSearch(await searchParams, p.today);
  return {
    title: { absolute: `${TEXTS[lang].yourData} · ${p.name}` },
    robots: { index: false, follow: false },
  };
}

export default async function GuestPage({
  params,
  searchParams,
}: PageProps<"/r/[slug]/datos">) {
  const p = await getWebProperty((await params).slug);
  const raw: RawParams = await searchParams;
  const s = readSearch(raw, p.today);
  const { lang } = s;
  const t = TEXTS[lang];
  const req = stayRequest(s);
  const ids = z.object({ type: z.uuid(), plan: z.uuid() }).safeParse(raw);
  const back = `/r/${p.slug}?${searchQuery(s)}`;
  if (!req || !ids.success) redirect(back);
  const { type, plan } = ids.data;
  const db = await createServiceReader();
  const holdQuoteId = await ownQuoteId();
  const [q, offers, policy] = await Promise.all([
    previewQuote(db, {
      ...req,
      propertyId: p.id,
      unitTypeId: type,
      ratePlanId: plan,
      channel: WEB_CHANNEL,
      today: p.today,
      holdQuoteId,
    }),
    loadWebOffers(db, p.id, p.currency, req.checkIn),
    db
      .from("rate_plans")
      .select("cancellation_policy")
      .eq("id", plan)
      .eq("property_id", p.id)
      .maybeSingle(),
  ]);
  const shell = {
    property: p,
    lang,
    langHref: (l: typeof lang) =>
      `/r/${p.slug}/datos?${searchQuery({ ...s, lang: l }, { type, plan })}`,
  };
  const tr = (v: string | null) => hotelText(p.engine, lang, v);
  if (!q.ok || !q.verified)
    return (
      <Shell {...shell}>
        <Notice testId="gone">
          <h1 className="text-xl font-semibold">{t.goneTitle}</h1>
          <a href={back} className={primaryButton}>
            {t.searchAgain}
          </a>
        </Notice>
      </Shell>
    );
  const cancellation =
    z.object({ texto: z.string() }).safeParse(policy.data?.cancellation_policy)
      .data?.texto ?? null;
  return (
    <Shell {...shell}>
      <a href={back} className="text-sm underline underline-offset-4">
        {t.back}
      </a>
      <GuestStep
        lang={lang}
        currency={p.currency}
        lodgingCents={q.totalCents}
        depositPct={q.depositPct}
        stay={
          <>
            <h1 className="font-heading text-xl font-semibold">{t.yourStay}</h1>
            <div className="text-sm">
              <p className="font-medium">{tr(q.unitType)}</p>
              <p>
                {dayText(lang, req.checkIn)} - {dayText(lang, req.checkOut)} (
                {t.nights(q.nights)})
              </p>
              <p>{t.people(req.adults, req.children)}</p>
              {q.ratePlan.includes && <p>{tr(q.ratePlan.includes)}</p>}
            </div>
          </>
        }
        terms={
          <>
            <Benefit property={p} lang={lang} />
            {cancellation && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium">{t.cancellation}:</span>{" "}
                {tr(cancellation)}
                {offers.some((o) => o.withDeposit) &&
                  ` ${t.cancellationExtras}`}
              </p>
            )}
          </>
        }
        hidden={{
          slug: p.slug,
          type,
          plan,
          in: req.checkIn,
          out: req.checkOut,
          adults: String(req.adults),
          ages: s.childrenAges.join(","),
          lang,
        }}
        extras={offers.map((o) => ({
          id: o.id,
          name: tr(o.name),
          description: tr(o.description),
          priceCents: o.priceCents,
          withDeposit: o.withDeposit,
          quantity: t.quantity(tr(o.name)),
        }))}
        labels={{
          extras: t.extras,
          extrasHint: t.extrasHint,
          withDeposit: t.extraWithDeposit,
          atProperty: t.extraAtProperty,
          lodging: t.lodging,
          total: t.total,
          depositNow: t.depositNow,
          balance: t.balance,
          yourData: t.yourData,
          firstName: t.firstName,
          lastName: t.lastName,
          email: t.email,
          phone: t.phone,
          phoneHint: t.phoneHint,
          comment: t.comment,
          consentEmail: t.consentEmail(p.name),
          consentWhatsapp: t.consentWhatsapp(p.name),
          consentAds: t.consentAds(p.name),
          dataText: t.dataText(p.name),
          continue: t.continue,
          sending: t.sending,
        }}
      />
    </Shell>
  );
}
