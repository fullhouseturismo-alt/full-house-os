// Estado y fuente de verdad: con qué está conectado el alojamiento, el semáforo de cada conexión,
// el aviso de riesgo si depende de iCal o Pxsol y, para quien puede, los controles para cambiarlo.
import { AlertTriangle } from "lucide-react";
import {
  CONNECTION_STATUS_LABEL,
  PROVIDER_LABEL,
  type ConnectionHealth,
  type ChannelProvider,
  type ConnectionStatus,
} from "@/domain/channels/health-view";
import {
  SOURCE_OF_TRUTH_LABEL,
  type SourceOfTruth,
} from "@/domain/channels/status-view";
import { HealthDot } from "./health-dot";
import { SourceControls } from "./source-controls";

export type ConnectionView = {
  id: string;
  provider: ChannelProvider;
  status: ConnectionStatus;
  externalPropertyId: string | null;
  certified: boolean;
  health: ConnectionHealth;
};

export function StatusCard({
  propertyId,
  source,
  summary,
  riskNotice,
  connections,
  editable,
  migrationReady,
}: {
  propertyId: string;
  source: SourceOfTruth;
  summary: string;
  riskNotice: { title: string; text: string } | null;
  connections: ConnectionView[];
  editable: boolean;
  migrationReady: boolean;
}) {
  const channex = connections.find(
    (c) => c.provider === "channex" && c.status !== "disconnected",
  );
  return (
    <section
      aria-labelledby="estado-title"
      className="rounded-xl border border-border p-4 sm:p-5"
      data-testid="channel-status"
      data-source={source}
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="min-w-0 space-y-3">
          <div>
            <h2
              id="estado-title"
              className="font-heading text-xl font-semibold"
            >
              Estado y fuente de verdad
            </h2>
            <p className="mt-1 text-sm">
              La disponibilidad sale de:{" "}
              <span className="font-semibold">
                {SOURCE_OF_TRUTH_LABEL[source]}
              </span>
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{summary}</p>
          </div>

          {riskNotice && (
            <div
              role="note"
              className="flex gap-2 rounded-lg border border-warning/60 bg-warning/15 px-3 py-2 text-sm"
              data-testid="channel-risk"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                <span className="font-semibold">{riskNotice.title}.</span>{" "}
                {riskNotice.text}
              </p>
            </div>
          )}

          {connections.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todavía no hay ninguna conexión con canales.
              {editable
                ? " Tocá Conectar con Channex para empezar."
                : " Pedile al dueño o al encargado que la haga."}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {connections.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-col gap-1 px-3 py-2 sm:flex-row sm:items-start sm:gap-3"
                >
                  <div className="flex min-w-0 items-center gap-2 sm:w-44 sm:shrink-0">
                    <span className="font-medium">
                      {PROVIDER_LABEL[c.provider]}
                    </span>
                    <HealthDot level={c.health.level} />
                  </div>
                  <div className="min-w-0 text-sm">
                    <p>
                      {CONNECTION_STATUS_LABEL[c.status]}
                      {c.provider === "channex" &&
                        (c.certified
                          ? " · Certificado"
                          : " · Entorno de prueba")}
                    </p>
                    <p className="text-muted-foreground">{c.health.text}</p>
                    {c.externalPropertyId && (
                      <p className="mt-0.5 font-mono text-xs break-all text-muted-foreground">
                        Id: {c.externalPropertyId}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {editable ? (
          <SourceControls
            propertyId={propertyId}
            current={source}
            channexConnected={Boolean(channex)}
            migrationReady={migrationReady}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Solo el dueño, el encargado o Full House pueden conectar canales o
            cambiar la fuente de verdad.
          </p>
        )}
      </div>
    </section>
  );
}
