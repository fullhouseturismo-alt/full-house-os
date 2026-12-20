// Viajes del huésped: los recorridos automáticos (estadía, cumpleaños, aniversario) con su orden de
// pasos, el modo acelerado para probarlos en minutos y las últimas reservas con lo que se les mandó.
import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { REJECT_REASON_TEXT, type ContactChannel, type RejectReason } from "@/domain/contact";
import { JOURNEYS, stepWhen, type JourneyKey } from "@/domain/journeys/steps";
import { getPanelContext } from "@/lib/auth";
import { AR_TZ, formatDate, formatDateTime } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { OnlyManagers } from "../../email/parts";
import { setAcceleratedAction, toggleJourneyAction } from "../actions";
import { CHANNEL_LABEL, CONTACT_TABS, loadJourneys, SEND_REASON } from "../data";
import { AutoTick } from "./auto-tick";

export const metadata: Metadata = { title: "Viajes del huésped" };

const PURPOSE: Record<string, string> = {
  service: "servicio",
  marketing: "venta",
  relationship: "relación",
  recovery: "recuperación",
};

const RUN_STATUS: Record<string, string> = {
  scheduled: "En curso",
  running: "En curso",
  done: "Terminado",
  cancelled: "Cortado",
};

const CANCEL: Record<string, string> = {
  reservation_cancelled: "la reserva se canceló",
  no_show: "no se presentó",
  journey_off: "el recorrido está apagado",
};

const reasonText = (r?: string) =>
  r === "late"
    ? "Llegó tarde: ya no tenía sentido"
    : ((r && (REJECT_REASON_TEXT[r as RejectReason] ?? SEND_REASON[r])) ?? "Sin motivo");

export default async function JourneysPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return <EmptyState icon={<Bell />} title="Viajes del huésped" description="Elegí un alojamiento." />;
  const db = await createClient();
  const { journeys, runs, minutesPerDay } = await loadJourneys(db, current.id);
  const editable = canManage(ctx, current.orgId, current.id);
  const tz = AR_TZ;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Viajes del huésped"
        description="Cada reserva recibe sus mensajes en el momento justo. Los de servicio salen por el canal más barato; los de venta piden permiso al motor de contacto."
      />
      <Tabs items={CONTACT_TABS} current="/contacto/viajes" />

      <Section title="Modo acelerado" testId="modo-acelerado">
        <p className="mb-3 text-sm text-muted-foreground">
          Para probar: cada día pasa en minutos y una reserva nueva recorre toda su secuencia enseguida,
          sin respetar el horario. Vale solo para este alojamiento y para las reservas que entren
          mientras está prendido.
        </p>
        {minutesPerDay ? (
          <div className="mb-3 space-y-1">
            <Badge data-testid="acelerado-prendido">
              Prendido: un día = {minutesPerDay === 1 ? "1 minuto" : `${minutesPerDay} minutos`}
            </Badge>
            <AutoTick propertyId={current.id} />
          </div>
        ) : (
          <p className="mb-3 text-sm" data-testid="acelerado-apagado">
            Apagado: los mensajes siguen el calendario real.
          </p>
        )}
        {editable ? (
          <ActionForm
            action={setAcceleratedAction}
            submit={minutesPerDay ? "Cambiar" : "Prender modo acelerado"}
            hidden={{ propertyId: current.id }}
            testId="guardar-acelerado"
            className="flex flex-wrap items-end gap-3"
            keep
          >
            <Field label="Un día dura" htmlFor="minutes">
              <NativeSelect id="minutes" name="minutes" defaultValue={String(minutesPerDay ?? 1)}>
                <NativeSelectOption value="1">1 minuto</NativeSelectOption>
                <NativeSelectOption value="2">2 minutos</NativeSelectOption>
                <NativeSelectOption value="5">5 minutos</NativeSelectOption>
                <NativeSelectOption value="0">Apagar el modo acelerado</NativeSelectOption>
              </NativeSelect>
            </Field>
          </ActionForm>
        ) : (
          <OnlyManagers />
        )}
      </Section>

      <Section title="Recorridos" testId="recorridos">
        <div className="space-y-4">
          {(Object.keys(JOURNEYS) as JourneyKey[]).map((key) => {
            const j = journeys.find((x) => x.key === key);
            const active = j?.active ?? true;
            return (
              <div key={key} className="rounded-lg border p-3" data-testid={`recorrido-${key}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-medium">{JOURNEYS[key].name}</p>
                  <div className="flex items-center gap-2">
                    <Badge variant={active ? "default" : "outline"}>{active ? "Prendido" : "Apagado"}</Badge>
                    {editable && (
                      <ActionForm
                        action={toggleJourneyAction}
                        submit={active ? "Apagar" : "Prender"}
                        hidden={{ propertyId: current.id, key, active: String(!active) }}
                        variant="outline"
                        size="sm"
                        className=""
                      />
                    )}
                  </div>
                </div>
                <ol className="mt-2 space-y-1 text-sm">
                  {JOURNEYS[key].steps.map((s, i) => (
                    <li key={s.key} className="flex gap-2">
                      <span className="w-5 shrink-0 text-muted-foreground">{i + 1}.</span>
                      <span>
                        {s.label} <span className="text-muted-foreground">({stepWhen(s)}, {PURPOSE[s.purpose]})</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            );
          })}
          <div className="rounded-lg border p-3 text-sm" data-testid="otras-secuencias">
            <p className="font-medium">Otras secuencias que ya andan</p>
            <ul className="mt-1 list-disc space-y-1 pl-5">
              <li>Seguimiento de cotizaciones sin respuesta (desde la bandeja).</li>
              <li>Reserva web empezada y sin pagar.</li>
            </ul>
            <p className="mt-1 text-muted-foreground">
              La encuesta de satisfacción y el mensaje después de la estadía llegan con la parte de
              satisfacción.
            </p>
          </div>
        </div>
      </Section>

      <Section title="Últimas reservas en viaje" testId="corridas">
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="sin-corridas">
            Todavía no hay reservas en viaje. Cada reserva confirmada nueva entra sola.
          </p>
        ) : (
          <ul className="space-y-3">
            {runs.map((r) => {
              const name = r.guests?.display_name ?? r.guests?.first_name ?? "Huésped";
              const key = r.journeys?.key as JourneyKey | undefined;
              return (
                <li key={r.id} className="rounded-lg border p-3" data-testid="corrida">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">
                      {name}
                      <span className="font-normal text-muted-foreground">
                        {" · "}
                        {key ? JOURNEYS[key].name : "Recorrido"}
                        {r.reservations
                          ? ` · ${formatDate(r.reservations.check_in, "UTC")} al ${formatDate(r.reservations.check_out, "UTC")}`
                          : ""}
                      </span>
                    </p>
                    <div className="flex items-center gap-2">
                      {r.accelerated_minutes && <Badge variant="outline">Acelerado</Badge>}
                      <Badge variant={r.status === "cancelled" ? "outline" : "secondary"}>
                        {RUN_STATUS[r.status] ?? r.status}
                      </Badge>
                    </div>
                  </div>
                  <ol className="mt-2 space-y-1 text-sm">
                    {r.log.map((l) => (
                      <li key={l.step} className="flex flex-wrap gap-x-2" data-testid={`paso-${l.step}`}>
                        <span className={l.status === "sent" ? "text-green-700 dark:text-green-400" : "text-muted-foreground"}>
                          {l.status === "sent" ? "Enviado" : "Salteado"}
                        </span>
                        <span>{l.label}</span>
                        <span className="text-muted-foreground">
                          {l.status === "sent"
                            ? `por ${CHANNEL_LABEL[l.channel as ContactChannel] ?? "canal"}${l.simulated ? " (simulado)" : ""}`
                            : reasonText(l.reason)}
                          {" · "}
                          {formatDateTime(l.at, tz)}
                        </span>
                      </li>
                    ))}
                  </ol>
                  {r.status === "cancelled" && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Se cortó: {CANCEL[r.cancel_reason ?? ""] ?? "sin motivo anotado"}.
                    </p>
                  )}
                  {r.status !== "cancelled" && r.status !== "done" && r.next_run_at && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Lo próximo sale el {formatDateTime(r.next_run_at, tz)}.
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
