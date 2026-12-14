// Con qué está conectado un alojamiento, dicho en castellano: cuál es la fuente de verdad de la
// disponibilidad y qué conexiones tiene. Puro.
import type { ChannelProvider, ConnectionStatus } from "./health-view";

export type SourceOfTruth = "internal" | "channex" | "pxsol" | "ical_only";

export const SOURCE_OF_TRUTH_LABEL: Record<SourceOfTruth, string> = {
  internal: "Full House OS (sin channel manager)",
  channex: "Channex",
  ical_only: "Calendarios iCal",
  pxsol: "Pxsol (en transición)",
};

/** Una frase que resume con qué está conectado el alojamiento. */
export function connectionSummary(
  source: SourceOfTruth,
  connections: { provider: ChannelProvider; status: ConnectionStatus }[],
): string {
  const live = connections.filter((c) => c.status !== "disconnected");
  const has = (p: ChannelProvider) => live.some((c) => c.provider === p);
  switch (source) {
    case "channex":
      return has("channex")
        ? "Conectado con Channex: la disponibilidad y las tarifas salen de acá hacia todas las OTAs en segundos."
        : "La fuente es Channex, pero no hay una conexión activa. Conectalo para que las OTAs reciban los cambios.";
    case "ical_only":
      return "Sincronizado por calendarios iCal: las OTAs se enteran de los cambios cada 15 minutos o más.";
    case "pxsol":
      return "En transición desde Pxsol: la disponibilidad se lee de Pxsol hasta que termine la migración.";
    case "internal":
      return has("channex")
        ? "Channex está conectado pero todavía no es la fuente de verdad. Terminá la migración para activarlo."
        : "Sin channel manager: las reservas de las OTAs no entran solas. Conectá Channex para empezar.";
  }
}
