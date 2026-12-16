// Web de reservas del alojamiento: buscador, opciones con precio total y fechas cercanas si no hay
// lugar. Se abre sola, desde un botón o adentro de un marco (?marco=1) en la web del hotel.
import type { Metadata } from "next";
import {
  readSearch,
  searchQuery,
  stayRequest,
  type RawParams,
} from "@/domain/booking-engine/params";
import {
  loadUnitTypes,
  searchStay,
  type TypeResult,
  type UnitTypeCard,
} from "@/domain/booking-engine/search";
import { hotelText, LANGS, type Lang } from "@/domain/booking-engine/settings";
import {
  dayText,
  HTML_LANG,
  moneyText,
  TEXTS,
} from "@/domain/booking-engine/texts";
import { appUrl } from "@/integrations/mercadopago";
import { photoUrl } from "@/lib/photos";
import { createServiceReader } from "@/lib/supabase/server";
import { ownQuoteId } from "@/lib/web-hold";
import { SearchForm } from "./client";
import {
  Benefit,
  getWebProperty,
  Help,
  Notice,
  primaryButton,
  Shell,
} from "./shared";

/** Origen de la visita: hay que llevarlo de página en página cuando se abre en un marco. */
const CARRY = [
  "fhos_aid",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "fbclid",
  "gclid",
  "ttclid",
];

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/r/[slug]">): Promise<Metadata> {
  const p = await getWebProperty((await params).slug);
  const { lang } = readSearch(await searchParams, p.today);
  const t = TEXTS[lang];
  const base = p.engine.domain
    ? `https://${p.engine.domain}`
    : `${appUrl()}/r/${p.slug}`;
  const url = (l: Lang) => (l === "es" ? base : `${base}?lang=${l}`);
  const title = t.title(p.name);
  const description = t.metaDescription(p.name, p.city ?? "");
  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical: url(lang),
      languages: Object.fromEntries(LANGS.map((l) => [HTML_LANG[l], url(l)])),
    },
    openGraph: { title, description, url: url(lang), type: "website" },
    // La demo no tiene que aparecer en Google.
    robots: p.isDemo ? { index: false, follow: false } : undefined,
  };
}

export default async function BookingPage({
  params,
  searchParams,
}: PageProps<"/r/[slug]">) {
  const p = await getWebProperty((await params).slug);
  const raw: RawParams = await searchParams;
  const s = readSearch(raw, p.today);
  const { lang } = s;
  const t = TEXTS[lang];
  const frame = raw.marco === "1";
  const carry = Object.fromEntries(
    CARRY.flatMap((k) => {
      const v = raw[k];
      return typeof v === "string" ? [[k, v.slice(0, 500)]] : [];
    }),
  );
  const keep = { ...carry, marco: frame ? "1" : null };
  const db = await createServiceReader();
  const req = stayRequest(s);
  const holdQuoteId = await ownQuoteId();
  const [types, found] = await Promise.all([
    loadUnitTypes(db, p.id),
    req ? searchStay(db, p.id, req, p.today, undefined, holdQuoteId) : null,
  ]);
  const results = new Map(found?.types.map((r) => [r.unitTypeId, r]));
  const plans = (u: UnitTypeCard) => results.get(u.id)?.plans ?? [];
  const available = types.filter((u) => plans(u).length > 0);
  const unverified =
    !available.length && types.some((u) => results.get(u.id)?.unverified);
  const nothing = !!found && !available.length && !unverified;
  const ordered = [...available, ...types.filter((u) => plans(u).length === 0)];
  const nights = available[0] ? (plans(available[0])[0]?.nights ?? 0) : 0;
  const tr = (v: string | null) => hotelText(p.engine, lang, v);

  return (
    <Shell
      property={p}
      lang={lang}
      langHref={(l) => `/r/${p.slug}?${searchQuery({ ...s, lang: l }, keep)}`}
      frame={frame}
      view
    >
      <div className="space-y-6">
        {!frame && (
          <div>
            <h1 className="font-heading text-3xl font-semibold sm:text-4xl">
              {t.title(p.name)}
            </h1>
            {p.engine.tagline && (
              <p className="mt-2 text-muted-foreground">
                {tr(p.engine.tagline)}
              </p>
            )}
          </div>
        )}
        <SearchForm
          key={searchQuery(s)}
          action={`/r/${p.slug}`}
          today={p.today}
          initial={{
            checkIn: s.checkIn ?? "",
            checkOut: s.checkOut ?? "",
            adults: s.adults,
            ages: s.childrenAges,
          }}
          labels={{
            checkIn: t.checkIn,
            checkOut: t.checkOut,
            adults: t.adults,
            children: t.children,
            search: t.search,
            searching: t.searching,
            childAge: Array.from({ length: 8 }, (_, i) => t.childAge(i + 1)),
            years: Array.from({ length: 18 }, (_, i) => t.years(i)),
          }}
          hidden={{
            ...carry,
            ...(lang === "es" ? {} : { lang }),
            ...(frame ? { marco: "1" } : {}),
          }}
        />
        <Benefit property={p} lang={lang} />
        {s.problem && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
          >
            {t.problem[s.problem]}
          </p>
        )}
        {unverified && (
          <Notice testId="unverified">
            <p>{t.unverified}</p>
            <Help property={p} lang={lang} />
          </Notice>
        )}
        {nothing && (
          <Notice testId="no-room">
            <p className="font-medium">{t.noneAvailable}</p>
            {found.alternatives.length > 0 ? (
              <>
                <p className="text-sm">{t.nearest}</p>
                <div className="flex flex-wrap gap-2">
                  {found.alternatives.map((a) => (
                    <a
                      key={a.checkIn}
                      href={`/r/${p.slug}?${searchQuery({ ...s, ...a }, keep)}`}
                      className="inline-flex min-h-11 items-center rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
                      data-testid="alternative"
                    >
                      {dayText(lang, a.checkIn)} - {dayText(lang, a.checkOut)}
                    </a>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-sm">{t.noNearest}</p>
            )}
            <Help property={p} lang={lang} />
          </Notice>
        )}
        <section aria-labelledby="unidades" className="space-y-4">
          <div>
            <h2 id="unidades" className="font-heading text-2xl font-semibold">
              {available.length ? t.results(nights) : t.ourUnits}
            </h2>
            {!found && !s.problem && (
              <p className="text-sm text-muted-foreground">{t.pickDates}</p>
            )}
          </div>
          <ul className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ordered.map((u, i) => {
              const r = results.get(u.id);
              return (
                <li
                  key={u.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
                  data-testid="unit-type"
                >
                  <Photos unit={u} name={tr(u.name)} eager={i === 0} />
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div>
                      <h3 className="text-lg font-semibold">{tr(u.name)}</h3>
                      <p className="text-sm text-muted-foreground">
                        {t.upTo(u.maxOccupancy)}
                      </p>
                    </div>
                    {u.description && (
                      <p className="text-sm">{tr(u.description)}</p>
                    )}
                    {u.amenities.length > 0 && (
                      <p className="text-xs text-muted-foreground first-letter:uppercase">
                        {u.amenities.map(tr).join(" · ")}
                      </p>
                    )}
                    {r && r.plans.length === 0 && (
                      <p
                        className="mt-auto text-sm text-muted-foreground"
                        data-testid="unavailable"
                      >
                        {whyNot(r, t)}
                      </p>
                    )}
                    {r && r.plans.length > 0 && (
                      <div className="mt-auto space-y-4">
                        {r.plans.map((q) => (
                          <div
                            key={q.ratePlan.id}
                            className="space-y-2 border-t border-border pt-3"
                          >
                            {(r.plans.length > 1 || q.ratePlan.includes) && (
                              <p className="text-sm">
                                {tr(q.ratePlan.includes || q.ratePlan.name)}
                              </p>
                            )}
                            <p>
                              <span className="block text-xs text-muted-foreground">
                                {t.totalFor(q.nights)}
                              </span>
                              <span
                                className="text-2xl font-semibold"
                                data-testid="total"
                              >
                                {moneyText(lang, q.totalCents, p.currency)}
                              </span>
                            </p>
                            <p className="text-sm text-muted-foreground">
                              {t.depositToday(
                                moneyText(lang, q.depositCents, p.currency),
                              )}
                            </p>
                            {q.unitsFree <= 2 && (
                              <p className="text-sm font-medium">
                                {t.left(q.unitsFree)}
                              </p>
                            )}
                            <a
                              href={`/r/${p.slug}/datos?${searchQuery(s, { ...carry, type: u.id, plan: q.ratePlan.id })}`}
                              target={frame ? "_top" : undefined}
                              className={`${primaryButton} w-full`}
                              aria-label={`${t.choose} ${tr(u.name)}`}
                            >
                              {t.choose}
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      {!frame && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "LodgingBusiness",
              name: p.name,
              url: p.engine.domain
                ? `https://${p.engine.domain}`
                : `${appUrl()}/r/${p.slug}`,
              address: {
                "@type": "PostalAddress",
                addressLocality: p.city ?? undefined,
                addressRegion: p.province ?? undefined,
                addressCountry: p.country,
              },
              image: types.flatMap((u) => u.photos.slice(0, 1).map(photoUrl)),
            }).replace(/</g, "\\u003c"),
          }}
        />
      )}
    </Shell>
  );
}

function whyNot(r: TypeResult, t: (typeof TEXTS)[Lang]): string {
  if (r.unverified) return t.unverified;
  const f = r.failure;
  if (f?.reason === "min_nights" && f.minNights)
    return t.minNights(f.minNights);
  if (
    !f ||
    f.reason === "unknown_unit_type" ||
    f.reason === "unknown_rate_plan"
  )
    return t.reason.no_rate;
  return t.reason[f.reason];
}

function Photos({
  unit,
  name,
  eager,
}: {
  unit: UnitTypeCard;
  name: string;
  eager: boolean;
}) {
  if (!unit.photos.length) return null;
  return (
    <div
      className="flex aspect-3/2 snap-x snap-mandatory overflow-x-auto bg-muted"
      tabIndex={unit.photos.length > 1 ? 0 : undefined}
    >
      {unit.photos.map((path, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- ya achicadas al subirlas
        <img
          key={path}
          src={photoUrl(path)}
          alt={name}
          width={900}
          height={600}
          loading={eager && i === 0 ? "eager" : "lazy"}
          fetchPriority={eager && i === 0 ? "high" : undefined}
          decoding="async"
          className="h-full w-full shrink-0 snap-center object-cover"
        />
      ))}
    </div>
  );
}
