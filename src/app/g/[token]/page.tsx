// Conserje del huésped: su reserva, el check-in online, lo que puede pedir, el chat con recepción y
// la información del alojamiento. Sin login: la llave es el token de la estadía.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { Section } from "@/components/desk/parts";
import { GuestChat } from "@/components/guest/chat";
import { GuestInfo, GuestWifi } from "@/components/guest/info";
import { GuestOffers } from "@/components/guest/offers";
import { GuestOrders } from "@/components/guest/orders";
import { PulseForm } from "@/components/guest/pulse";
import { RequestForm } from "@/components/guest/request-form";
import { GuestShell } from "@/components/guest/shell";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { loadGuestChat } from "@/domain/concierge/chat";
import { pulseToday } from "@/domain/concierge/pulse";
import { conciergeSettings, requestOptions } from "@/domain/concierge/settings";
import { surveyAnswer, surveyOpen } from "@/domain/satisfaction/survey";
import { formatLongDate } from "@/lib/dates";
import { guestStay } from "@/lib/guest-link";
import { guestOffers, guestOrders } from "@/lib/guest-offers";
import {
  guestPulseAction,
  guestRequestAction,
  orderOfferAction,
  seenOfferAction,
  simulateOrderPaymentAction,
} from "./actions";

export const metadata: Metadata = { title: "Tu estadía" };

const day = (d: string) => formatLongDate(`${d}T12:00:00Z`);
const TASK: Record<string, string> = {
  open: "Recibido",
  in_progress: "En camino",
  done: "Listo",
};

export default async function GuestHome({
  params,
  searchParams,
}: PageProps<"/g/[token]">) {
  const { token } = await params;
  const s = await guestStay(token);
  if (!s) notFound();
  const { reservation: r, property, settings, db, ref } = s;
  const concierge = conciergeSettings(property.settings);
  const estado = (await searchParams).pago;
  const surveyReady = surveyOpen(r, s.today);
  const [offers, orders, chat, answered, tasks, survey] = await Promise.all([
    guestOffers(s),
    guestOrders(s),
    s.open ? loadGuestChat(db, ref) : [],
    s.inHouse ? pulseToday(db, ref, s.today) : true,
    s.inHouse
      ? db
          .from("tasks")
          .select("id, title, status, created_at")
          .eq("reservation_id", r.id)
          .eq("origin", "guest_app")
          .not("source_ref", "like", "order:%")
          .neq("status", "cancelled")
          .order("created_at", { ascending: false })
          .limit(5)
          .then(({ data, error }) => {
            if (error) throw error;
            return data;
          })
      : [],
    surveyReady ? surveyAnswer(db, r.id) : null,
  ]);
  return (
    <GuestShell
      name={property.name}
      city={property.city}
      settings={property.settings}
    >
      <h1 className="font-heading text-2xl font-semibold">
        Hola{r.guests?.first_name ? `, ${r.guests.first_name}` : ""}.{" "}
        {s.inHouse
          ? "Te damos la bienvenida."
          : r.status === "checked_out"
            ? "Gracias por venir."
            : "Esta es tu reserva."}
      </h1>
      <dl
        className="space-y-3 rounded-xl border border-border bg-card p-4 text-sm"
        data-testid="guest-stay"
      >
        <div>
          <dt className="text-muted-foreground">Llegada</dt>
          <dd className="font-medium first-letter:uppercase">
            {day(r.check_in)}, desde las {settings.check_in_time}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Salida</dt>
          <dd className="font-medium first-letter:uppercase">
            {day(r.check_out)}, hasta las {settings.check_out_time}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Unidad</dt>
          <dd className="font-medium">
            {(s.inHouse && s.unitName) || r.unit_types?.name}
          </dd>
        </div>
      </dl>
      {surveyReady && (
        <Section title="¿Cómo te fue?" testId="guest-survey-card">
          {survey ? (
            <p className="text-sm">Gracias por contarnos.</p>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted-foreground">
                Tres preguntas, un minuto. Nos sirve para mejorar.
              </p>
              <ButtonLink href={`/g/${token}/encuesta`} className="h-11 w-full">
                Contar cómo me fue
              </ButtonLink>
            </>
          )}
        </Section>
      )}
      {r.status === "checked_out" ? null : !s.open ? (
        <p className="text-sm text-muted-foreground">
          Esta reserva ya no está activa. Si tenés dudas, escribile al
          alojamiento.
        </p>
      ) : s.completed ? (
        !s.inHouse && (
          <p
            className="rounded-lg border border-success/50 bg-success/10 px-4 py-3 text-sm"
            data-testid="guest-checkin-done"
          >
            Tu check-in online está listo. Si hay que corregir algo, avisá en
            recepción.
          </p>
        )
      ) : (
        <div className="space-y-2">
          <ButtonLink href={`/g/${token}/checkin`} className="h-11 w-full">
            Hacer el check-in online
          </ButtonLink>
          <p className="text-center text-xs text-muted-foreground">
            {s.inHouse
              ? "Faltan los datos del registro de pasajeros. Lleva dos minutos."
              : "Lleva dos minutos y cuando llegás solo retirás la llave."}
          </p>
        </div>
      )}
      {s.open && r.status !== "tentative" && (
        <GuestWifi concierge={concierge} />
      )}
      {s.inHouse && (
        <Section title="Pedir algo" testId="guest-requests">
          <RequestForm
            token={token}
            options={requestOptions(concierge)
              .filter((o) => o.on)
              .map(({ key, label, detail }) => ({ key, label, detail }))}
            action={guestRequestAction}
          />
          {tasks.length > 0 && (
            <ul
              className="mt-4 divide-y divide-border border-t border-border"
              data-testid="guest-tasks"
            >
              {tasks.map((t) => (
                <li
                  key={t.id}
                  className="flex justify-between gap-3 py-2 text-sm"
                >
                  <span className="wrap-anywhere">{t.title}</span>
                  <span className="shrink-0 text-muted-foreground">
                    {TASK[t.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {s.inHouse &&
        (answered ? (
          <p
            className="rounded-lg border border-border bg-card px-4 py-3 text-sm"
            data-testid="pulse-done"
          >
            Gracias por contarnos cómo va todo.
          </p>
        ) : (
          <Section title="¿Cómo va todo?" testId="guest-pulse-card">
            <PulseForm token={token} action={guestPulseAction} />
          </Section>
        ))}
      <GuestOrders
        token={token}
        orders={orders}
        simulate={simulateOrderPaymentAction}
        returned={typeof estado === "string" ? estado : null}
      />
      {offers && (
        <GuestOffers
          token={token}
          {...offers}
          order={orderOfferAction}
          seen={seenOfferAction}
        />
      )}
      {s.open && r.guest_id && r.status !== "tentative" && (
        <Section title="Chat con recepción" testId="guest-chat-card">
          <GuestChat token={token} initial={chat} />
        </Section>
      )}
      <GuestInfo
        concierge={concierge}
        reception={settings}
        whatsapp={bookingEngineSettings(property.settings).whatsapp}
        kids={r.children > 0}
      />
    </GuestShell>
  );
}
