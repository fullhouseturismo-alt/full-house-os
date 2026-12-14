// Salud del channel manager (paso 7): último envío por conexión, errores recientes en castellano,
// reservas de OTA que entraron hoy, alertas de doble venta pendientes y la disponibilidad propia
// contra la informada. Cada número lleva su etiqueta de confianza.
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";
import {
  PROVIDER_LABEL,
  type ChannelProvider,
  type HealthLevel,
} from "@/domain/channels/health-view";
import { AvailabilityGrid, type AvailabilityRow } from "./availability-grid";
import { HealthDot } from "./health-dot";
import { SyncNowButton } from "./sync-now-button";

export type LastPushView = {
  connectionId: string;
  provider: ChannelProvider;
  agoText: string;
  atText: string | null;
  level: HealthLevel;
  resultText: string;
};

export type SyncErrorView = { id: string; atText: string; text: string };
export type ChannelCountView = {
  channel: string;
  label: string;
  count: number;
};
export type OverbookingView = {
  id: string;
  detectedText: string;
  reservationId: string | null;
  conflictingId: string | null;
  label: string;
  notes: string | null;
};

export function HealthSection({
  propertyId,
  canSync,
  syncTargets,
  lastPushes,
  errors,
  todayByChannel,
  todayTotal,
  overbookings,
  availability,
  availabilityConfidence,
  reportedAvailable,
  horizonDays,
}: {
  propertyId: string;
  canSync: boolean;
  syncTargets: { channex: boolean; ical: boolean };
  lastPushes: LastPushView[];
  errors: SyncErrorView[];
  todayByChannel: ChannelCountView[];
  todayTotal: number;
  overbookings: OverbookingView[];
  availability: AvailabilityRow[];
  availabilityConfidence: Confidence;
  reportedAvailable: boolean;
  horizonDays: number;
}) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-prose text-sm text-muted-foreground">
          Si algo está en rojo, tocá Sincronizar ahora. Si sigue, avisá a Full
          House.
        </p>
        {canSync && (
          <SyncNowButton
            propertyId={propertyId}
            channex={syncTargets.channex}
            ical={syncTargets.ical}
          />
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Último envío" testId="health-last-push">
          {lastPushes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay canales conectados. Conectá Channex arriba para que los
              cambios lleguen a las OTAs.
            </p>
          ) : (
            <ul className="space-y-3">
              {lastPushes.map((p) => (
                <li key={p.connectionId} className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {PROVIDER_LABEL[p.provider]}
                    </span>
                    <HealthDot level={p.level} />
                    <ConfidenceBadge level="verified" />
                  </div>
                  <p className="mt-0.5 text-sm">
                    <span className="font-semibold">{p.agoText}</span>
                    {p.atText && (
                      <span className="text-muted-foreground">
                        {" "}
                        ({p.atText})
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {p.resultText}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Reservas de OTAs que entraron hoy" testId="health-today">
          <div className="flex items-baseline gap-2">
            <span className="font-heading text-3xl font-semibold tabular-nums">
              {todayTotal}
            </span>
            <ConfidenceBadge level="verified" />
          </div>
          {todayByChannel.length === 0 ? (
            <p className="mt-1 text-sm text-muted-foreground">
              Hoy no entró ninguna reserva por OTA.
            </p>
          ) : (
            <ul className="mt-2 space-y-1 text-sm">
              {todayByChannel.map((c) => (
                <li key={c.channel} className="flex justify-between gap-3">
                  <span>{c.label}</span>
                  <span className="font-semibold tabular-nums">{c.count}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        title="Alertas de doble venta sin resolver"
        testId="overbooking-list"
      >
        {overbookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No hay ninguna. Si entra una reserva que choca, aparece acá y te
            avisamos por WhatsApp.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {overbookings.map((o) => (
              <li
                key={o.id}
                className="py-2 first:pt-0 last:pb-0"
                data-testid={`overbooking-${o.id}`}
              >
                <p className="text-sm">
                  <span className="font-medium text-destructive">
                    {o.label}
                  </span>{" "}
                  <span className="text-muted-foreground">
                    · detectada {o.detectedText}
                  </span>
                </p>
                {o.notes && (
                  <p className="text-sm text-muted-foreground">{o.notes}</p>
                )}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {o.reservationId && (
                    <Link
                      href={`/reservas/${o.reservationId}`}
                      className="font-medium underline underline-offset-2"
                    >
                      Ver la reserva que entró
                    </Link>
                  )}
                  {o.conflictingId && (
                    <Link
                      href={`/reservas/${o.conflictingId}`}
                      className="underline underline-offset-2"
                    >
                      Ver con cuál choca
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Errores recientes" testId="health-errors">
        {errors.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sin errores en los últimos 7 días.
          </p>
        ) : (
          <ul className="space-y-2">
            {errors.map((e) => (
              <li key={e.id} className="text-sm">
                <span className="text-muted-foreground">{e.atText}</span>
                <p>{e.text}</p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel
        title={`Disponibilidad de los próximos ${horizonDays} días`}
        testId="health-availability"
        badge={<ConfidenceBadge level={availabilityConfidence} />}
      >
        <p className="mb-3 text-sm text-muted-foreground">
          {reportedAvailable
            ? "Unidades libres por noche acá y, en rojo, donde el canal muestra otra cosa."
            : "Unidades libres por noche según Full House OS. La comparación con lo que muestra Channex todavía no está disponible: mirá la extranet de cada OTA para chequear."}
        </p>
        {availability.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Cargá tipos de unidad en Alojamientos para ver la disponibilidad.
          </p>
        ) : (
          <AvailabilityGrid rows={availability} />
        )}
      </Panel>
    </div>
  );
}

function Panel({
  title,
  testId,
  badge,
  children,
}: {
  title: string;
  testId: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="min-w-0 rounded-xl border border-border p-4"
      data-testid={testId}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="font-heading text-lg font-semibold">{title}</h2>
        {badge}
      </div>
      {children}
    </section>
  );
}
