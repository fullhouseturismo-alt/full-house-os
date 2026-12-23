// Último paso de la reserva web: pagar la seña y ver cómo quedó. El id de la dirección es la llave,
// así que la página no se indexa ni le pasa su dirección a otros sitios.
import { conversionEventId } from "@/domain/conversions/mapping";
import * as Sentry from "@sentry/nextjs";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { z } from "zod";
import { previewQuote } from "@/domain/booking/load";
import { extrasTotal, readExtras } from "@/domain/booking-engine/confirm";
import { searchQuery } from "@/domain/booking-engine/params";
import type { WebProperty } from "@/domain/booking-engine/property";
import { WEB_CHANNEL } from "@/domain/booking-engine/search";
import {
  hotelText,
  langFrom,
  type Lang,
} from "@/domain/booking-engine/settings";
import {
  dateTimeText,
  dayText,
  moneyText,
  TEXTS,
} from "@/domain/booking-engine/texts";
import {
  createDepositLink,
  canSimulatePayment,
} from "@/integrations/mercadopago/checkout";
import { activeHold, HOLD_MINUTES } from "@/domain/pms/hold";
import { createServiceReader } from "@/lib/supabase/server";
import {
  holdAgainAction,
  simulateWebDepositAction,
  stopRemindersAction,
} from "../../actions";
import { Countdown, Refresh } from "../../client";
import { Row } from "../../row";
import {
  Benefit,
  getWebProperty,
  Help,
  primaryButton,
  Shell,
} from "../../shared";

export const metadata: Metadata = {
  title: { absolute: "Reserva" },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

const Items = z.looseObject({
  unit_type_id: z.string(),
  unit_type: z.string(),
  rate_plan_id: z.string(),
  check_in: z.string(),
  check_out: z.string(),
  adults: z.number(),
  children: z.number(),
  children_ages: z.array(z.number()).catch([]),
});

async function loadQuote(p: WebProperty, quoteId: string) {
  if (!z.uuid().safeParse(quoteId).success) return null;
  const { data: q } = await (
    await createServiceReader()
  )
    .from("quotes")
    .select(
      "id, status, items, total_cents, deposit_cents, currency, valid_until, language, extras, reservations(guest_token, status)",
    )
    .eq("id", quoteId)
    .eq("property_id", p.id)
    .eq("created_by_type", "web")
    .maybeSingle();
  const items = Items.safeParse(q?.items);
  return q && items.success ? { ...q, items: items.data } : null;
}
type Quote = NonNullable<Awaited<ReturnType<typeof loadQuote>>>;

const tokenOf = (q: Quote) =>
  q.reservations.find((r) => r.status !== "cancelled")?.guest_token;

export default async function ReservaPage({
  params,
  searchParams,
}: PageProps<"/r/[slug]/reserva/[quoteId]">) {
  const { slug, quoteId } = await params;
  const { estado, lang: langParam, baja } = await searchParams;
  const p = await getWebProperty(slug);
  const q = await loadQuote(p, quoteId);
  if (!q) notFound();
  const i = q.items;
  const lang = langFrom(langParam ?? q.language);
  const t = TEXTS[lang];
  const money = (c: number) => moneyText(lang, c, p.currency);
  const deposit = Number(q.deposit_cents);
  const lodging = Number(q.total_cents);
  const extras = readExtras(q.extras);
  const total = lodging + extrasTotal(q.extras);
  const confirmed = q.status === "paid" && !!tokenOf(q);
  return (
    <Shell
      property={p}
      lang={lang}
      langHref={(l) => `/r/${p.slug}/reserva/${q.id}?lang=${l}`}
      pixelEvent={
        confirmed
          ? {
              event: "deposit_paid",
              id: conversionEventId("deposit_paid", q.id),
              // El mismo valor que manda el servidor: el total de la reserva, no la seña.
              value: total / 100,
              currency: q.currency,
            }
          : q.status === "sent" && !estado
            ? {
                event: "booking_started",
                id: conversionEventId("booking_started", q.id),
                value: total / 100,
                currency: q.currency,
              }
            : undefined
      }
    >
      <div className="mx-auto max-w-lg space-y-5">
        {await status(p, q, lang, typeof estado === "string" ? estado : "")}
        <section
          className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm"
          data-testid="summary"
        >
          <h2 className="font-heading text-lg font-semibold">{t.yourStay}</h2>
          <div>
            <p className="font-medium">
              {hotelText(p.engine, lang, i.unit_type)}
            </p>
            <p>
              {dayText(lang, i.check_in)} - {dayText(lang, i.check_out)}
            </p>
            <p>{t.people(i.adults, i.children)}</p>
          </div>
          <dl className="space-y-1.5 border-t border-border pt-3">
            <Row label={t.lodging} value={money(lodging)} />
            {extras.map((e) => (
              <Row
                key={e.offer_id}
                label={`${e.quantity} x ${hotelText(p.engine, lang, e.name)}${
                  e.with_deposit ? "" : ` (${t.extraAtProperty.toLowerCase()})`
                }`}
                value={money(e.quantity * e.unit_price_cents)}
              />
            ))}
            <Row label={t.total} value={money(total)} strong />
            <Row label={t.depositNow} value={money(deposit)} />
            <Row label={t.balance} value={money(total - deposit)} />
          </dl>
          <Benefit property={p} lang={lang} />
        </section>
        {baja === "ok" ? (
          <p role="status" className="text-sm">
            {t.stopped}
          </p>
        ) : (
          // Desde el email se puede pedir la baja siempre, aunque la reserva ya esté paga o vencida.
          (q.status === "sent" || baja === "1") && (
            <form action={stopRemindersAction}>
              <input type="hidden" name="quoteId" value={q.id} />
              <button
                type="submit"
                className="min-h-11 text-sm text-muted-foreground underline underline-offset-4"
              >
                {t.stopReminders}
              </button>
            </form>
          )
        )}
      </div>
    </Shell>
  );
}

/** Qué ve la persona según cómo está su reserva. */
async function status(
  p: WebProperty,
  q: Quote,
  lang: Lang,
  estado: string,
): Promise<ReactNode> {
  const db = await createServiceReader();
  const t = TEXTS[lang];
  const i = q.items;
  const deposit = moneyText(lang, Number(q.deposit_cents), p.currency);
  const again = (
    <a
      href={`/r/${p.slug}?${searchQuery({
        lang,
        adults: i.adults,
        childrenAges: i.children_ages,
        checkIn: i.check_in,
        checkOut: i.check_out,
      })}`}
      className={primaryButton}
    >
      {t.searchAgain}
    </a>
  );

  if (q.status === "paid") {
    const token = tokenOf(q);
    if (token)
      return (
        <State title={t.confirmedTitle} testId="confirmed" good>
          <p>{t.confirmedText(deposit)}</p>
          <a href={`/g/${token}`} className={primaryButton}>
            {t.checkinButton}
          </a>
        </State>
      );
    // Pagó y no hay reserva: o se está registrando, o el candado no lo dejó entrar.
    const { data: payments } = await db
      .from("payments")
      .select("id")
      .eq("quote_id", q.id);
    const { count } = await db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("property_id", p.id)
      .in(
        "source_ref",
        (payments ?? []).map((x) => `payment:${x.id}`),
      );
    return count ? (
      <State title={t.noRoomTitle} testId="paid-no-room">
        <p>{t.noRoomText(deposit)}</p>
        <Help property={p} lang={lang} />
      </State>
    ) : (
      <Processing text={t.processing} />
    );
  }

  // Volvió de Mercado Pago con el pago hecho: manda eso, aunque la fecha se haya ocupado.
  if (estado === "aprobado") return <Processing text={t.processing} />;
  if (estado === "pendiente") return <Processing text={t.pending} />;
  if (
    q.status !== "sent" ||
    (q.valid_until && new Date(q.valid_until) <= new Date())
  )
    return (
      <State title={t.expiredTitle} testId="expired">
        <p>{t.expiredText}</p>
        {again}
      </State>
    );

  const rejected = estado === "rechazado" && (
    <p className="text-destructive">{t.rejected}</p>
  );
  const hold = await activeHold(db, q.id);
  if (hold) {
    const left = (Date.parse(hold.expiresAt) - Date.now()) / 1000;
    return (
      <State title={t.payTitle} testId="pay">
        {rejected}
        <Countdown seconds={Math.max(0, Math.ceil(left))} label={t.holdTime} />
        <p>{t.payText(HOLD_MINUTES)}</p>
        {await payButton(p, q, lang, deposit)}
      </State>
    );
  }

  // No pagó en los 15 minutos, o volvió más tarde: se guarda de nuevo solo si la persona lo pide.
  const free = await previewQuote(db, {
    propertyId: p.id,
    unitTypeId: i.unit_type_id,
    ratePlanId: i.rate_plan_id,
    checkIn: i.check_in,
    checkOut: i.check_out,
    adults: i.adults,
    children: i.children,
    childrenAges: i.children_ages,
    channel: WEB_CHANNEL,
    today: p.today,
  });
  if (!free.ok || !free.verified)
    return (
      <State title={t.goneTitle} testId="gone">
        <p>{t.goneText}</p>
        {again}
      </State>
    );

  return (
    <State title={t.holdAgainTitle} testId="hold-again">
      {rejected}
      {estado === "limite" ? (
        <>
          <p>{t.holdLimit}</p>
          <Help property={p} lang={lang} />
        </>
      ) : (
        <>
          <p>
            {t.holdAgainText(
              HOLD_MINUTES,
              q.valid_until
                ? dateTimeText(lang, q.valid_until, p.timezone)
                : "",
            )}
          </p>
          <form action={holdAgainAction}>
            <input type="hidden" name="quoteId" value={q.id} />
            <button type="submit" className={`${primaryButton} w-full`}>
              {t.holdAgain(HOLD_MINUTES)}
            </button>
          </form>
        </>
      )}
    </State>
  );
}

/** El botón de pago. Solo existe mientras la fecha está guardada: el link vence a la misma hora. */
async function payButton(
  p: WebProperty,
  q: Quote,
  lang: Lang,
  deposit: string,
): Promise<ReactNode> {
  const t = TEXTS[lang];
  if (canSimulatePayment(p.isDemo))
    return (
      <form action={simulateWebDepositAction} className="space-y-2">
        <input type="hidden" name="quoteId" value={q.id} />
        <button
          type="submit"
          className={`${primaryButton} w-full`}
          data-testid="simulate-deposit"
        >
          {t.simulate(deposit)}
        </button>
        <p className="text-xs text-muted-foreground">{t.simulated}</p>
      </form>
    );
  const link = await createDepositLink(await createServiceReader(), q.id).catch(
    (err: unknown) => {
      Sentry.captureException(err);
      return null;
    },
  );
  return link ? (
    <a
      href={link.url}
      className={`${primaryButton} w-full`}
      data-testid="pay-deposit"
    >
      {t.pay(deposit)}
    </a>
  ) : (
    <>
      <p data-testid="no-online-pay">{t.noOnlinePay}</p>
      <Help property={p} lang={lang} />
    </>
  );
}

function State({
  title,
  children,
  testId,
  good,
}: {
  title: string;
  children: ReactNode;
  testId: string;
  good?: boolean;
}) {
  return (
    <section
      className={`space-y-4 rounded-xl border p-4 ${good ? "border-success/50 bg-success/10" : "border-border bg-card"}`}
      data-testid={testId}
    >
      <h1 className="font-heading text-2xl font-semibold">{title}</h1>
      {children}
    </section>
  );
}

function Processing({ text }: { text: string }) {
  return (
    <div
      role="status"
      className="rounded-xl border border-border bg-card p-4"
      data-testid="processing"
    >
      <p>{text}</p>
      <Refresh />
    </div>
  );
}
