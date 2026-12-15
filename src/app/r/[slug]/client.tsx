"use client";
// Partes de la web de reservas que corren en el teléfono del huésped: rastreo de la visita, píxel
// del hotel, buscador de fechas y formulario de datos.
import Script from "next/script";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { webTotals } from "@/domain/booking-engine/extras";
import type { Lang } from "@/domain/booking-engine/settings";
import { moneyText } from "@/domain/booking-engine/texts";
import type { Currency } from "@/lib/money";
import { startBookingAction } from "./actions";
import { Row } from "./row";

type Fhos = { track: (n: string, p?: object) => void; visit?: () => object };
declare global {
  interface Window {
    FHOS?: Fhos;
    fbq?: (...args: unknown[]) => void;
  }
}

const field =
  "h-12 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";
const button =
  "inline-flex h-12 w-full items-center justify-center rounded-lg bg-primary px-5 text-base font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60";

/** Anota la visita al motor y, dentro de un marco, le avisa su alto a la web del hotel. */
export function Tracker({ view, frame }: { view: boolean; frame: boolean }) {
  useEffect(() => {
    if (!view) return;
    let tries = 0;
    const id = setInterval(() => {
      if (window.FHOS) window.FHOS.track("booking_engine_view");
      if (window.FHOS || ++tries > 40) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [view]);
  useEffect(() => {
    if (!frame || window.parent === window) return;
    const send = () =>
      window.parent.postMessage({ type: "fhos-alto", height: document.body.scrollHeight }, "*");
    const ro = new ResizeObserver(send);
    ro.observe(document.body);
    send();
    return () => ro.disconnect();
  }, [frame]);
  return null;
}

/** Píxel de Meta del hotel. El eventID es el mismo que sale del servidor, así Meta cuenta uno solo. */
export function Pixel({
  id,
  event,
}: {
  id: string;
  event?: { name: string; id: string; value: number; currency: string };
}) {
  const track = event
    ? `fbq('track',${JSON.stringify(event.name)},${JSON.stringify({ value: event.value, currency: event.currency })},{eventID:${JSON.stringify(event.id)}});`
    : "";
  return (
    <Script id={`meta-${event?.name ?? "vista"}`} strategy="afterInteractive">
      {`if(!window.fbq){!function(f,b,e,v,n,t,s){n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init',${JSON.stringify(id)});}fbq('track','PageView');${track}`}
    </Script>
  );
}

/** Vuelve a pedir la página cada 4 segundos, hasta 2 minutos, mientras se registra el pago. */
export function Refresh() {
  const router = useRouter();
  useEffect(() => {
    let n = 0;
    const id = setInterval(() => {
      if (++n > 30) clearInterval(id);
      else router.refresh();
    }, 4000);
    return () => clearInterval(id);
  }, [router]);
  return null;
}

const REFRESH_SECONDS = 30;

/**
 * Cuánto falta para que se libere la fecha guardada. Cuenta desde lo que dijo el servidor, así no
 * importa si el reloj del teléfono está mal. Al llegar a cero, y cada medio minuto por si algo cambió,
 * vuelve a pedir la página.
 */
export function Countdown({ seconds, label }: { seconds: number; label: string }) {
  const router = useRouter();
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const end = Date.now() + seconds * 1000;
    let asked = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      const rest = Math.max(0, Math.ceil((end - now) / 1000));
      setLeft(rest);
      if (now - asked >= (rest > 0 ? REFRESH_SECONDS : 3) * 1000 || (rest === 0 && asked < end)) {
        asked = now;
        router.refresh();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [seconds, router]);
  return (
    <p className="flex flex-wrap items-baseline gap-x-2" data-testid="hold">
      {label}{" "}
      <span role="timer" className="font-heading text-2xl font-semibold tabular-nums">
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
      </span>
    </p>
  );
}

const nextDay = (d: string) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export type SearchLabels = {
  checkIn: string;
  checkOut: string;
  adults: string;
  children: string;
  search: string;
  searching: string;
  childAge: string[];
  years: string[];
};

export function SearchForm({
  action,
  today,
  initial,
  labels: l,
  hidden,
}: {
  action: string;
  today: string;
  initial: { checkIn: string; checkOut: string; adults: number; ages: number[] };
  labels: SearchLabels;
  hidden: Record<string, string>;
}) {
  // Las fechas las guarda el navegador: en un celular lento se pueden elegir antes de que cargue React
  // y no se pierden.

  const outRef = useRef<HTMLInputElement>(null);
  const childrenRef = useRef<HTMLSelectElement>(null);
  const [ages, setAges] = useState(initial.ages);
  const setCount = (n: number) => setAges((now) => Array.from({ length: n }, (_, i) => now[i] ?? 5));
  const [busy, setBusy] = useState(false);
  // Al volver con "atrás" el navegador restaura la página tal como quedó: se libera el botón.
  useEffect(() => {
    const show = () => {
      setBusy(false);
      setCount(Number(childrenRef.current?.value ?? 0));
    };
    if (document.readyState === "complete") show();
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);
  return (
    <form
      action={action}
      method="get"
      onSubmit={() => setBusy(true)}
      className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-card p-4 md:grid-cols-4"
      data-testid="search"
    >
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="space-y-1 text-sm font-medium">
        {l.checkIn}
        <input
          type="date"
          name="in"
          required
          min={today}
           
          defaultValue={initial.checkIn}
          onChange={(e) => {
            const v = e.target.value;
            const out = outRef.current;
            if (!v || !out) return;
            out.min = nextDay(v);
            if (out.value && out.value <= v) out.value = nextDay(v);
          }}
          className={field}
        />
      </label>
      <label className="space-y-1 text-sm font-medium">
        {l.checkOut}
        <input
          type="date"
          name="out"
          required
          min={initial.checkIn ? nextDay(initial.checkIn) : today}
          ref={outRef}
          defaultValue={initial.checkOut}
          className={field}
        />
      </label>
      <label className="space-y-1 text-sm font-medium">
        {l.adults}
        <select name="adults" defaultValue={initial.adults} className={field}>
          {Array.from({ length: Math.max(10, initial.adults) }, (_, i) => (
            <option key={i + 1}>{i + 1}</option>
          ))}
        </select>
      </label>
      <label className="space-y-1 text-sm font-medium">
        {l.children}
        <select
          name="kids"
          ref={childrenRef}
          defaultValue={initial.ages.length}
          onChange={(e) => setCount(Number(e.target.value))}
          className={field}
        >
          {l.childAge.map((_, i) => (
            <option key={i}>{i}</option>
          ))}
          <option>{l.childAge.length}</option>
        </select>
      </label>
      {ages.map((a, i) => (
        <label key={i} className="space-y-1 text-sm font-medium">
          {l.childAge[i]}
          <select
            value={a}
            onChange={(e) => setAges(ages.map((x, j) => (j === i ? Number(e.target.value) : x)))}
            className={field}
          >
            {l.years.map((y, n) => (
              <option key={n} value={n}>
                {y}
              </option>
            ))}
          </select>
        </label>
      ))}
      {ages.length > 0 && <input type="hidden" name="ages" value={ages.join(",")} />}
      <div className="col-span-2 md:col-span-4">
        <button type="submit" disabled={busy} className={button}>
          {busy ? l.searching : l.search}
        </button>
      </div>
    </form>
  );
}

type ExtraOption = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  withDeposit: boolean;
  quantity: string;
};
type Chosen = Record<string, number>;

/** Resumen con el total y la seña al día con los extras elegidos, y el formulario de datos. */
export function GuestStep({
  lang,
  currency,
  lodgingCents,
  depositPct,
  stay,
  terms,
  ...form
}: {
  lang: Lang;
  currency: Currency;
  lodgingCents: number;
  depositPct: number;
  stay: ReactNode;
  terms: ReactNode;
  hidden: Record<string, string>;
  extras: ExtraOption[];
  labels: GuestLabels;
}) {
  const [chosen, setChosen] = useState<Chosen>({});
  const l = form.labels;
  const money = (c: number) => moneyText(lang, c, currency);
  const picked = form.extras.flatMap((e) =>
    chosen[e.id] ? [{ ...e, quantity: chosen[e.id]!, unitCents: e.priceCents }] : [],
  );
  const totals = webTotals(lodgingCents, depositPct, picked);
  return (
    <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section
        className="h-fit space-y-3 rounded-xl border border-border bg-card p-4 lg:order-2"
        data-testid="summary"
      >
        {stay}
        <dl className="space-y-1.5 border-t border-border pt-3 text-sm">
          <Row label={l.lodging} value={money(lodgingCents)} />
          {picked.map((e) => (
            <Row
              key={e.id}
              label={`${e.quantity} x ${e.name}${e.withDeposit ? "" : ` (${l.atProperty.toLowerCase()})`}`}
              value={money(e.quantity * e.unitCents)}
            />
          ))}
          {picked.length > 0 && <Row label={l.total} value={money(totals.totalCents)} strong />}
          <Row label={l.depositNow} value={money(totals.depositCents)} strong />
          <Row label={l.balance} value={money(totals.balanceCents)} />
        </dl>
        {terms}
      </section>
      <GuestForm {...form} money={money} deposit={money(totals.depositCents)} onChosen={setChosen} />
    </div>
  );
}

export type GuestLabels = {
  extras: string;
  extrasHint: string;
  withDeposit: string;
  atProperty: string;
  lodging: string;
  total: string;
  depositNow: string;
  balance: string;
  yourData: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  phoneHint: string;
  comment: string;
  consentEmail: string;
  consentWhatsapp: string;
  dataText: string;
  continue: string;
  sending: string;
};

function GuestForm({
  hidden,
  extras,
  labels: l,
  money,
  deposit,
  onChosen,
}: {
  hidden: Record<string, string>;
  extras: ExtraOption[];
  labels: GuestLabels;
  money: (cents: number) => string;
  deposit: string;
  onChosen: (c: Chosen) => void;
}) {
  const ref = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(startBookingAction, null);
  const [visit, setVisit] = useState("");
  // React vacía el formulario después de enviarlo: si hubo un error, vuelve lo que estaba escrito.
  const v = state?.values ?? {};
  // Se lee del formulario: incluye lo elegido antes de que cargara la página y lo que vuelve tras un error.
  const readExtras = () => {
    if (!ref.current) return;
    const fd = new FormData(ref.current);
    onChosen(Object.fromEntries(extras.map((e) => [e.id, Number(fd.get(`extra-${e.id}`)) || 0])));
  };
  const attempt = state?.attempt ?? 0;
  useEffect(() => {
    readExtras();
    // Solo al cargar y después de cada envío; los cambios los toma onChange.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);
  return (
    <form
      key={attempt}
      ref={ref}
      onChange={(e) => {
        if ((e.target as HTMLElement).tagName === "SELECT") readExtras();
      }}
      action={action}
      onFocus={() => {
        if (!visit && window.FHOS?.visit) setVisit(JSON.stringify(window.FHOS.visit()));
      }}
      className="space-y-6"
      data-testid="guest-form"
    >
      {Object.entries(hidden).map(([k, value]) => (
        <input key={k} type="hidden" name={k} value={value} />
      ))}
      <input type="hidden" name="visit" value={visit} />
      {extras.length > 0 && (
        <fieldset className="space-y-3">
          <legend className="font-heading text-xl font-semibold">{l.extras}</legend>
          <p className="text-sm text-muted-foreground">{l.extrasHint}</p>
          {extras.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium">{e.name}</p>
                {e.description && <p className="text-muted-foreground">{e.description}</p>}
                <p>{money(e.priceCents)}</p>
                <p className="text-xs text-muted-foreground">{e.withDeposit ? l.withDeposit : l.atProperty}</p>
              </div>
              <select
                name={`extra-${e.id}`}
                aria-label={e.quantity}
                defaultValue={v[`extra-${e.id}`] ?? "0"}
                className={`${field} max-w-20 shrink-0`}
              >
                {Array.from({ length: 11 }, (_, n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </div>
          ))}
        </fieldset>
      )}
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-3 font-heading text-xl font-semibold">{l.yourData}</legend>
        <label className="space-y-1 text-sm font-medium">
          {l.firstName}
          <input name="firstName" required maxLength={80} autoComplete="given-name" defaultValue={v.firstName} className={field} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          {l.lastName}
          <input name="lastName" required maxLength={80} autoComplete="family-name" defaultValue={v.lastName} className={field} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          {l.email}
          <input name="email" type="email" required maxLength={200} autoComplete="email" defaultValue={v.email} className={field} />
        </label>
        <label className="space-y-1 text-sm font-medium">
          {l.phone}
          <input name="phone" type="tel" required maxLength={40} autoComplete="tel" aria-describedby="phone-hint" defaultValue={v.phone} className={field} />
          <span id="phone-hint" className="block text-xs font-normal text-muted-foreground">
            {l.phoneHint}
          </span>
        </label>
        <label className="space-y-1 text-sm font-medium sm:col-span-2">
          {l.comment}
          <textarea name="comment" rows={2} maxLength={500} defaultValue={v.comment} className={`${field} h-auto py-2`} />
        </label>
        {/* Trampa para robots: una persona no ve este campo. */}
        <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
      </fieldset>
      <div className="space-y-3 text-sm">
        <label className="flex items-start gap-2">
          <input type="checkbox" name="consentEmail" defaultChecked={v.consentEmail === "on"} className="mt-0.5 size-5 shrink-0" />
          {l.consentEmail}
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="consentWhatsapp" defaultChecked={v.consentWhatsapp === "on"} className="mt-0.5 size-5 shrink-0" />
          {l.consentWhatsapp}
        </label>
        <p className="text-xs text-muted-foreground">{l.dataText}</p>
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          {state.error}
        </p>
      )}
      <p className="flex justify-between gap-3 font-semibold" aria-live="polite" data-testid="deposit-now">
        <span>{l.depositNow}</span>
        <span>{deposit}</span>
      </p>
      <button type="submit" disabled={pending} className={button}>
        {pending ? l.sending : l.continue}
      </button>
    </form>
  );
}
