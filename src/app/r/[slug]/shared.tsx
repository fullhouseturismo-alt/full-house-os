// Marco común de la web de reservas: marca del hotel, idioma, ayuda por WhatsApp y rastreo.
import "server-only";
import { notFound } from "next/navigation";
import Script from "next/script";
import { cache, type CSSProperties, type ReactNode } from "react";
import { loadWebProperty, slugForDomain, type WebProperty } from "@/domain/booking-engine/property";
import { hotelText, LANGS, readableOn, type Lang } from "@/domain/booking-engine/settings";
import { HTML_LANG, LANG_NAME, TEXTS } from "@/domain/booking-engine/texts";
import { photoUrl } from "@/lib/photos";
import { createServiceClient } from "@/lib/supabase/service";
import { Pixel, Tracker } from "./client";

/** Alojamiento publicado. "dominio--x" llega del proxy cuando el hotel usa su propio dominio. */
export const getWebProperty = cache(async (slug: string): Promise<WebProperty> => {
  const db = createServiceClient();
  const host = slug.startsWith("dominio--") ? slug.slice(9) : null;
  const real = host ? await slugForDomain(db, host) : slug;
  const p = real ? await loadWebProperty(db, real) : null;
  if (!p) notFound();
  return p;
});

export function Shell({
  property: p,
  lang,
  langHref,
  frame = false,
  view = false,
  pixelEvent,
  children,
}: {
  property: WebProperty;
  lang: Lang;
  langHref: (l: Lang) => string;
  /** Adentro del marco de la web del hotel: sin encabezado ni pie. */
  frame?: boolean;
  view?: boolean;
  pixelEvent?: { name: "InitiateCheckout" | "Purchase"; id: string; value: number; currency: string };
  children: ReactNode;
}) {
  const t = TEXTS[lang];
  const { engine } = p;
  const style = {
    "--primary": engine.color,
    "--primary-foreground": readableOn(engine.color),
    "--ring": engine.color,
  } as CSSProperties;
  const place = [p.city, p.province].filter(Boolean).join(", ");
  return (
    <div
      lang={HTML_LANG[lang]}
      style={style}
      className={frame ? "bg-background text-foreground" : "min-h-dvh bg-background text-foreground"}
      data-testid="web-reservas"
    >
      {/* Después de activarse la página: t.js marca los links y React tiene que encontrarlos intactos. */}
      <Script src="/t.js" data-property={p.slug} strategy="afterInteractive" />
      <Tracker view={view} frame={frame} />
      {engine.meta_pixel_id && <Pixel id={engine.meta_pixel_id} event={pixelEvent} />}
      {!frame && (
        <header className="border-b border-border">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
            <a href={`/r/${p.slug}${lang === "es" ? "" : `?lang=${lang}`}`} className="flex min-w-0 items-center gap-3">
              {engine.logo_path && (
                // eslint-disable-next-line @next/next/no-img-element -- logo ya achicado al subirlo
                <img src={photoUrl(engine.logo_path)} alt="" className="h-10 w-auto max-w-24 object-contain" />
              )}
              <span className="min-w-0">
                <span className="block truncate font-heading text-lg font-semibold">{p.name}</span>
                {place && <span className="block truncate text-xs text-muted-foreground">{place}</span>}
              </span>
            </a>
            <nav aria-label={t.language} className="flex shrink-0 gap-1">
              {LANGS.map((l) => (
                <a
                  key={l}
                  href={langHref(l)}
                  hrefLang={HTML_LANG[l]}
                  aria-label={LANG_NAME[l]}
                  aria-current={l === lang ? "true" : undefined}
                  className={`grid size-9 place-items-center rounded-md text-xs font-medium uppercase ${l === lang ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted"}`}
                >
                  {l}
                </a>
              ))}
            </nav>
          </div>
          {p.isDemo && (
            <p className="bg-muted px-4 py-1.5 text-center text-xs text-muted-foreground">
              Alojamiento de demostración: las reservas y los pagos son de prueba.
            </p>
          )}
        </header>
      )}
      <main className={`mx-auto max-w-5xl px-4 ${frame ? "py-3" : "py-6"}`}>{children}</main>
      {!frame && engine.whatsapp && (
        <footer className="mx-auto max-w-5xl px-4 pb-10">
          <Help property={p} lang={lang} />
        </footer>
      )}
    </div>
  );
}

export function Help({ property: p, lang }: { property: WebProperty; lang: Lang }) {
  if (!p.engine.whatsapp) return null;
  const t = TEXTS[lang];
  return (
    <a
      href={`https://wa.me/${p.engine.whatsapp.slice(1)}?text=${encodeURIComponent(t.helpMessage(p.name))}`}
      target="_blank"
      rel="noreferrer"
      className="text-sm font-medium underline underline-offset-4"
    >
      {t.help}
    </a>
  );
}

export function Benefit({ property: p, lang }: { property: WebProperty; lang: Lang }) {
  if (!p.engine.benefit) return null;
  return (
    <p className="rounded-lg border border-success/40 bg-success/10 px-3 py-2 text-sm" data-testid="benefit">
      <span className="font-medium">{TEXTS[lang].directBenefit}:</span> {hotelText(p.engine, lang, p.engine.benefit)}
    </p>
  );
}

export function Notice({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-4" role="status" data-testid={testId}>
      {children}
    </div>
  );
}

export function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? "text-base font-semibold" : ""}`}>
      <dt>{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

export const primaryButton =
  "inline-flex h-12 items-center justify-center rounded-lg bg-primary px-5 text-base font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60";
