// Reservas web: cómo se ve y dónde se publica el motor del hotel, sus fotos y las reservas que
// empezaron por ahí, con el origen de cada una y su recordatorio.
import type { Metadata } from "next";
import { Globe } from "lucide-react";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  listWebBookings,
  REMINDER_REASON,
  webStats,
  webTexts,
} from "@/domain/booking-engine/admin";
import { loadUnitTypes, loadWebOffers } from "@/domain/booking-engine/search";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { appUrl } from "@/integrations/mercadopago";
import { isMercadoPagoMock } from "@/integrations/mercadopago/checkout";
import { isEmailSimulated } from "@/integrations/resend";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { photoUrl } from "@/lib/photos";
import { createClient } from "@/lib/supabase/server";
import {
  remindNowAction,
  saveBookingEngineAction,
  saveDescriptionAction,
  saveExtraPaymentAction,
  translateAction,
} from "./actions";
import { CopyField, PhotoUploader } from "./client";

export const metadata: Metadata = { title: "Reservas web" };
export const maxDuration = 60;

const day = (d: string) => formatDate(`${d}T12:00:00Z`);

type Booking = Awaited<ReturnType<typeof listWebBookings>>[number];

function reminderText(r: NonNullable<Booking["reminder"]>, simulated: boolean) {
  const why = REMINDER_REASON[r.cancel_reason ?? r.skip_reason ?? ""];
  if (r.status === "scheduled")
    return `Recordatorio: sale el ${formatDateTime(r.due_at)}`;
  if (r.status === "sent" && r.sent_at)
    return r.channel === "email"
      ? `Recordatorio ${simulated ? "generado (el email todavía es simulado)" : "enviado por email"} el ${formatDateTime(r.sent_at)}`
      : `Recordatorio enviado por WhatsApp el ${formatDateTime(r.sent_at)}`;
  if (r.status === "failed") return "Recordatorio: no se pudo enviar";
  return `Sin recordatorio${why ? `: ${why}` : ""}`;
}

export default async function MotorReservasPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Globe />}
        title="Reservas web"
        description="Elegí un alojamiento para configurar su web de reservas."
      />
    );
  const db = await createClient();
  const { data: p } = await db
    .from("properties")
    .select("settings")
    .eq("id", current.id)
    .single();
  const engine = bookingEngineSettings(p?.settings);
  const [bookings, stats, types, texts, offers] = await Promise.all([
    listWebBookings(db, current.id),
    webStats(db, current.id),
    loadUnitTypes(db, current.id),
    webTexts(db, current.id, current.currency, engine),
    loadWebOffers(db, current.id, current.currency),
  ]);
  const manager = canManage(ctx, current.orgId, current.id);
  const simulated = isEmailSimulated();
  const app = appUrl();
  const url = `${app}/r/${current.slug}`;
  const missing = texts.filter((t) => !engine.translations[t]).length;
  const numbers: [string, number, Confidence][] = [
    ["Visitas a la web de reservas", stats.views, "proxy"],
    ["Reservas empezadas", stats.started, "verified"],
    [
      "Con seña pagada",
      stats.paid,
      isMercadoPagoMock() ? "hypothesis" : "verified",
    ],
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Reservas web"
        description="Tu página para que te reserven directo, sin comisión."
        actions={
          <Badge variant={engine.enabled ? "default" : "outline"}>
            {engine.enabled ? "Publicada" : "Sin publicar"}
          </Badge>
        }
      />

      <dl className="grid gap-3 sm:grid-cols-3" data-testid="web-stats">
        {numbers.map(([label, n, level]) => (
          <div
            key={label}
            className="rounded-xl border border-border bg-card p-4"
          >
            <dt className="text-sm text-muted-foreground">
              {label}, últimos 30 días
            </dt>
            <dd className="mt-1 flex items-center gap-2">
              <span className="text-2xl font-semibold">{n}</span>
              <ConfidenceBadge level={level} />
            </dd>
          </div>
        ))}
      </dl>

      <Section title="Reservas que empezaron en la web">
        {bookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay. Cuando alguien deje sus datos en tu web de reservas
            lo vas a ver acá, aunque no pague.
          </p>
        ) : (
          <ul className="divide-y divide-border" data-testid="web-bookings">
            {bookings.map((b) => (
              <li
                key={b.id}
                className="space-y-1.5 py-3 text-sm first:pt-0"
                data-testid="web-booking"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {b.guestId ? (
                    <Link
                      href={`/huespedes/${b.guestId}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {b.guest}
                    </Link>
                  ) : (
                    <span className="font-medium">{b.guest}</span>
                  )}
                  <Badge
                    variant={
                      b.paid
                        ? b.reservationId
                          ? "default"
                          : "destructive"
                        : "outline"
                    }
                  >
                    {b.paid
                      ? b.reservationId
                        ? "Confirmada"
                        : "Pagó y no hay lugar"
                      : b.expired
                        ? "Venció sin pagar"
                        : "Sin pagar"}
                  </Badge>
                </div>
                <p>
                  {b.unitType}, del {day(b.checkIn)} al {day(b.checkOut)}.
                  Alojamiento {formatMoney(b.totalCents, b.currency)}
                  {b.extrasCents > 0 &&
                    `, extras ${formatMoney(b.extrasCents, b.currency)}`}
                  , seña {formatMoney(b.depositCents, b.currency)}.
                </p>
                <p className="text-muted-foreground">
                  Empezó el {formatDateTime(b.createdAt)}. Origen: {b.origin}.
                </p>
                {!b.paid && b.holdUntil && (
                  <p data-testid="hold-until">
                    Está pagando: la fecha queda guardada hasta el{" "}
                    {formatDateTime(b.holdUntil)} y después se libera sola.
                  </p>
                )}
                {b.reservationId && (
                  <Link
                    href={`/reservas/${b.reservationId}`}
                    className="inline-block underline underline-offset-4"
                  >
                    Ver la reserva
                  </Link>
                )}
                {!b.paid && b.reminder && (
                  <div className="space-y-2">
                    <p data-testid="reminder">
                      {reminderText(b.reminder, simulated)}.
                    </p>
                    {b.reminder.body && (
                      <details className="rounded-lg border border-border">
                        <summary className="cursor-pointer px-3 py-2">
                          Ver el mensaje
                        </summary>
                        <p className="border-t border-border p-3 wrap-anywhere whitespace-pre-line">
                          {b.reminder.body}
                        </p>
                      </details>
                    )}
                    {current.isDemo &&
                      manager &&
                      b.reminder.status === "scheduled" && (
                        <ActionForm
                          action={remindNowAction}
                          submit="Generar el recordatorio ahora"
                          variant="outline"
                          size="sm"
                          hidden={{
                            propertyId: current.id,
                            followupId: b.reminder.id,
                          }}
                        >
                          <p className="text-xs text-muted-foreground">
                            Solo en la demo: evita esperar las 2 horas.
                          </p>
                        </ActionForm>
                      )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Tu página">
        <div className="space-y-4">
          {engine.enabled ? (
            <a
              href={`/r/${current.slug}`}
              target="_blank"
              rel="noreferrer"
              className="inline-block text-sm font-medium underline underline-offset-4"
            >
              Abrir mi web de reservas
            </a>
          ) : (
            <p className="text-sm text-muted-foreground">
              Todavía no está publicada: nadie la puede ver. Se publica desde
              Configuración, acá abajo.
            </p>
          )}
          <CopyField
            label="Link para redes y WhatsApp"
            value={url}
            testId="engine-url"
          />
          <CopyField
            label="Botón para tu web"
            value={`<a href="${url}" style="background:${engine.color};color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">Reservar</a>`}
            testId="engine-button"
          />
          <CopyField
            label="Buscador adentro de tu web"
            value={`<div data-fhos-reservas="${current.slug}"></div><script src="${app}/reservas.js" async></script>`}
            testId="engine-frame"
          />
          <p className="text-xs text-muted-foreground">
            Pasale el código a quien maneja tu web. Para saber de qué anuncio
            vino cada reserva, la web también tiene que tener el script de
            rastreo.
          </p>
        </div>
      </Section>

      {manager && (
        <>
          <Section title="Configuración">
            <ActionForm
              keep
              action={saveBookingEngineAction}
              submit="Guardar"
              hidden={{ propertyId: current.id }}
              testId="engine-settings"
              className="space-y-4"
            >
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={engine.enabled}
                  className="mt-0.5 size-5"
                />
                <span>
                  Publicar la web de reservas
                  <span className="block text-xs text-muted-foreground">
                    Si la despublicás, el link deja de andar en el acto.
                  </span>
                </span>
              </label>
              <Field
                label="Beneficio por reservar directo"
                htmlFor="benefit"
                hint="Un regalo de alto valor y bajo costo, como salida tardía, desayuno o un trago de bienvenida. Se muestra al lado del precio y le llega a recepción en la reserva. No es una rebaja."
              >
                <Input
                  id="benefit"
                  name="benefit"
                  maxLength={160}
                  defaultValue={engine.benefit}
                />
              </Field>
              <Field label="Frase de presentación" htmlFor="tagline">
                <Input
                  id="tagline"
                  name="tagline"
                  maxLength={200}
                  defaultValue={engine.tagline}
                />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Color de los botones" htmlFor="color">
                  <Input
                    id="color"
                    name="color"
                    type="color"
                    defaultValue={engine.color}
                    className="h-10 w-20 p-1"
                  />
                </Field>
                <Field
                  label="WhatsApp para dudas"
                  htmlFor="whatsapp"
                  hint="Con código de país. Ejemplo: +54 9 351 123 4567"
                >
                  <Input
                    id="whatsapp"
                    name="whatsapp"
                    type="tel"
                    defaultValue={engine.whatsapp}
                  />
                </Field>
                <Field
                  label="Dominio propio (opcional)"
                  htmlFor="domain"
                  hint="Ejemplo: reservas.tuhotel.com. Full House lo conecta antes de que funcione."
                >
                  <Input
                    id="domain"
                    name="domain"
                    defaultValue={engine.domain}
                  />
                </Field>
                <Field
                  label="ID del píxel de Meta (opcional)"
                  htmlFor="meta_pixel_id"
                  hint="Lo da quien maneja tu pauta."
                >
                  <Input
                    id="meta_pixel_id"
                    name="meta_pixel_id"
                    inputMode="numeric"
                    defaultValue={engine.meta_pixel_id}
                  />
                </Field>
              </div>
            </ActionForm>
            <div className="mt-5 space-y-1.5 border-t border-border pt-4">
              <p className="text-sm font-medium">Logo</p>
              <PhotoUploader
                propertyId={current.id}
                label={engine.logo_path ? "Cambiar logo" : "Subir logo"}
                name="Logo"
                photos={
                  engine.logo_path
                    ? [
                        {
                          path: engine.logo_path,
                          url: photoUrl(engine.logo_path),
                        },
                      ]
                    : []
                }
              />
            </div>
          </Section>

          <Section title="Cómo se cobran los extras">
            {offers.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No hay extras para ofrecer antes de la llegada.
              </p>
            ) : (
              <ActionForm
                keep
                action={saveExtraPaymentAction}
                submit="Guardar extras"
                hidden={{ propertyId: current.id }}
                testId="engine-extras"
              >
                <p className="text-sm text-muted-foreground">
                  Todos se suman al total de la reserva. Los que van con la seña
                  se cobran completos por adelantado, además del porcentaje del
                  alojamiento. Si no elegís, van con la seña los que hay que
                  preparar antes. Vale para las reservas nuevas.
                </p>
                <ul className="divide-y divide-border">
                  {offers.map((o) => (
                    <li
                      key={o.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
                    >
                      <span>
                        <span className="font-medium">{o.name}</span>,{" "}
                        {formatMoney(o.priceCents, current.currency)}
                      </span>
                      <NativeSelect
                        name={`pay-${o.id}`}
                        aria-label={`Cómo se cobra ${o.name}`}
                        defaultValue={o.withDeposit ? "deposit" : "property"}
                      >
                        <NativeSelectOption value="deposit">
                          Se cobra con la seña
                        </NativeSelectOption>
                        <NativeSelectOption value="property">
                          Se paga en el hotel
                        </NativeSelectOption>
                      </NativeSelect>
                    </li>
                  ))}
                </ul>
              </ActionForm>
            )}
          </Section>

          <Section title="Fotos y descripción">
            {types.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Primero cargá tus unidades en Tarifas.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {types.map((u) => (
                  <li
                    key={u.id}
                    className="space-y-3 py-4 first:pt-0"
                    data-testid="unit-photos"
                  >
                    <h3 className="font-medium">{u.name}</h3>
                    <PhotoUploader
                      propertyId={current.id}
                      unitTypeId={u.id}
                      label="Subir fotos"
                      name={u.name}
                      photos={u.photos.map((path) => ({
                        path,
                        url: photoUrl(path),
                      }))}
                    />
                    <ActionForm
                      keep
                      action={saveDescriptionAction}
                      submit="Guardar descripción"
                      variant="outline"
                      size="sm"
                      hidden={{ propertyId: current.id, unitTypeId: u.id }}
                    >
                      <textarea
                        name="description"
                        rows={2}
                        maxLength={600}
                        aria-label={`Descripción de ${u.name}`}
                        defaultValue={u.description ?? ""}
                        className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm"
                      />
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Inglés y portugués">
            <ActionForm
              action={translateAction}
              submit="Traducir mis textos"
              hidden={{ propertyId: current.id }}
              testId="engine-translate"
            >
              <p className="text-sm text-muted-foreground">
                Los botones y avisos ya están en los tres idiomas. Esto traduce
                lo que escribiste vos: unidades, beneficio, extras y
                cancelación.{" "}
                {missing
                  ? `Faltan ${missing} textos; mientras tanto se ven en castellano.`
                  : "Está todo traducido."}
              </p>
            </ActionForm>
          </Section>
        </>
      )}
    </div>
  );
}
