// Puente entre las pantallas de Canales y las acciones de servidor de Channex e iCal. Todas
// devuelven { ok, value } o { ok: false, message } con un mensaje en castellano.
import type { LocalKind } from "@/domain/channels/mapping-view";
import type { SourceOfTruth } from "@/domain/channels/status-view";
import * as channex from "@/app/(panel)/canales/actions";
import * as ical from "@/app/(panel)/canales/ical-actions";
import type { ActionOutcome } from "./use-action";

export async function connectChannex(
  propertyId: string,
): Promise<ActionOutcome<unknown>> {
  return channex.connectChannexAction({ propertyId });
}
export async function saveMapping(input: {
  propertyId: string;
  kind: LocalKind;
  localId: string;
  unitTypeId: string | null;
  externalId: string;
}): Promise<ActionOutcome<{ saved: boolean }>> {
  return channex.saveChannelMappingAction({
    propertyId: input.propertyId,
    kind: input.kind,
    localId: input.localId,
    unitTypeId: input.unitTypeId,
    externalId: input.externalId || null,
  });
}
export async function createMissingInChannex(
  propertyId: string,
): Promise<ActionOutcome<unknown>> {
  return channex.createMissingInChannexAction({ propertyId });
}
/** Sincroniza todo lo que tenga conectado el alojamiento: envío completo a Channex y lectura de iCal. */
export async function syncNow(
  propertyId: string,
  what: { channex: boolean; ical: boolean },
): Promise<ActionOutcome<{ text: string }>> {
  const parts: string[] = [];
  if (what.channex) {
    const r = await channex.syncChannexNowAction({ propertyId });
    if (!r.ok) return r;
    const st = r.value.push.status;
    parts.push(
      st === "ok"
        ? "Se mandó todo de nuevo a Channex."
        : st === "partial"
          ? "Se mandó a Channex, pero algunas fechas no se actualizaron: mirá Errores recientes."
          : "Channex no recibió el envío ahora; queda en cola y se reintenta solo.",
    );
  }
  if (what.ical) {
    const r = await ical.syncIcalNow({ propertyId });
    if (!r.ok) return r;
    parts.push(
      r.value.failed > 0
        ? `Se leyeron los calendarios iCal: ${r.value.failed} de ${r.value.feeds} con error.`
        : `Se leyeron ${r.value.feeds} calendarios iCal.`,
    );
  }
  if (parts.length === 0)
    return {
      ok: false,
      message: "No hay canales conectados para sincronizar.",
    };
  return { ok: true, value: { text: parts.join(" ") } };
}

export async function setSourceOfTruth(
  propertyId: string,
  source: SourceOfTruth,
): Promise<ActionOutcome<unknown>> {
  return channex.setSourceOfTruthAction({ propertyId, source });
}
export async function addIcalFeed(input: {
  propertyId: string;
  unitId: string;
  url: string;
}): Promise<ActionOutcome<{ synced: boolean; error: string | null }>> {
  return ical.addIcalFeed(input);
}
export async function deleteIcalFeed(input: {
  propertyId: string;
  feedId: string;
}): Promise<ActionOutcome<unknown>> {
  return ical.deleteIcalFeed(input);
}
export async function rotateIcalExport(input: {
  propertyId: string;
  unitId: string;
}): Promise<ActionOutcome<{ url: string }>> {
  return ical.rotateIcalExport(input);
}
