// Lecturas de apoyo para la pantalla de Canales que dependen de lo que exponen los módulos de
// Channex e iCal: aviso de riesgo, link de exportación iCal, texto de error de un calendario y
// disponibilidad informada al canal. Se arman acá para que la pantalla no cambie si cambian esas
// firmas.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { syncErrorText } from "@/domain/channels/health-view";
import { icalExportUrl as buildExportUrl } from "@/domain/channels/ical-view";
import {
  channelRiskNotice,
  type ChannelRiskNotice,
} from "@/domain/channels/risk";
import type { SourceOfTruth } from "@/domain/channels/status-view";
import { reportedAvailability } from "@/domain/channels/channex-push";
import { channexApi } from "@/integrations/channex";
import { ICAL_ERROR_TEXT } from "@/integrations/ical";
import { appUrl } from "@/integrations/mercadopago";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

/** Aviso de riesgo de doble venta según la fuente de verdad, o null si no hay riesgo extra. */
export function channelRiskText(
  source: SourceOfTruth,
): ChannelRiskNotice | null {
  return channelRiskNotice(source);
}

/** Link público de exportación iCal de una unidad. */
export function icalExportUrl(token: string): string {
  return buildExportUrl(appUrl(), token);
}

const KNOWN_ICAL_ERRORS = Object.values(ICAL_ERROR_TEXT);

/** Error de un calendario importado, sin detalles técnicos. */
export function icalFeedErrorText(raw: string): string {
  const known = KNOWN_ICAL_ERRORS.find((t) => raw.startsWith(t));
  if (known) return `${known} Revisá que el link siga andando.`;
  if (/^(El|La|No) /.test(raw)) return raw.replace(/\s*\([^)]*\)\s*$/, "");
  return syncErrorText(raw);
}

/**
 * Disponibilidad que informó el channel manager por tipo y noche ("tipo:fecha" → libres), o null si
 * todavía no hay forma de leerla.
 */
export async function loadReportedAvailability(
  db: Db,
  propertyId: string,
  from: string,
  to: string,
): Promise<Map<string, number> | null> {
  try {
    return await reportedAvailability(db, channexApi().client, propertyId, from, to);
  } catch {
    return null;
  }
}
