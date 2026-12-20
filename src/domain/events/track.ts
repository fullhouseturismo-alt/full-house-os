// Registro de eventos: un solo camino para anotar lo que pasa con cada huésped, con nombre
// estándar, clave para no duplicar y etiqueta de confianza según de dónde viene el dato.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;
type Confidence = Database["public"]["Enums"]["confidence"];

/** Nombres permitidos (docs/MODELO-DATOS.md, sección Eventos). No inventar otros. */
export const EVENT_NAMES = [
  "page_view",
  "booking_engine_view",
  "booking_started",
  "booking_abandoned",
  "whatsapp_click",
  "form_submit",
  "conversation_started",
  "message_received",
  "message_sent",
  "audio_transcribed",
  "handoff_requested",
  "manager_notified",
  "objection_logged",
  "bot_unanswered",
  "lead_qualified",
  "quote_sent",
  "payment_link_sent",
  "deposit_paid",
  "reservation_confirmed",
  "reservation_modified",
  "reservation_cancelled",
  "ota_reservation_received",
  "opportunity_lost",
  "quote_followup_sent",
  "quote_followup_cancelled",
  "quote_expired",
  "pre_arrival_sent",
  "checkin_online_completed",
  "checked_in",
  "request_created",
  "task_completed",
  "offer_shown",
  "offer_accepted",
  "order_placed",
  "pulse_answered",
  "folio_charge",
  "invoice_issued",
  "checked_out",
  "nps_answered",
  "review_requested",
  "review_posted",
  "rebooked",
  "contact_scheduled",
  "contact_rejected",
  "email_sent",
  "email_opened",
  "email_clicked",
  "email_bounced",
  "email_unsubscribed",
  "overbooking_alert",
  "channel_sync_failed",
  "cash_session_closed",
  "daily_close_done",
  "opt_in_granted",
  "opt_out",
  "journey_step_sent",
  "journey_step_skipped",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** Eventos que puede mandar el script de la web del hotel. */
export const WEB_EVENT_NAMES = [
  "page_view",
  "booking_engine_view",
  "booking_started",
  "booking_abandoned",
  "whatsapp_click",
  "form_submit",
] as const satisfies readonly EventName[];

export type ClickIds = Partial<
  Record<
    | "fbclid"
    | "gclid"
    | "gbraid"
    | "wbraid"
    | "ttclid"
    | "ctwa_clid"
    | "fbp"
    | "fbc"
    | "ttp"
    | "ga"
    | "ga_session",
    string
  >
>;
export type Utm = Partial<
  Record<
    "utm_source" | "utm_medium" | "utm_campaign" | "utm_content" | "utm_term",
    string
  >
>;

export type EventSource =
  | "web"
  | "whatsapp"
  | "instagram"
  | "webchat"
  | "panel"
  | "system"
  | "provider";

/**
 * Etiqueta de confianza (docs/METRICAS.md): lo que viene de un registro propio o de un ID de
 * clic es VERIFICADO; la web sin ID de clic (solo UTM o directo) es PROXY.
 */
export function confidenceFor(
  source: EventSource,
  clickIds: ClickIds = {},
): Confidence {
  if (source !== "web") return "verified";
  return clickIds.fbclid ||
    clickIds.gclid ||
    clickIds.gbraid ||
    clickIds.wbraid ||
    clickIds.ttclid ||
    clickIds.ctwa_clid
    ? "verified"
    : "proxy";
}

/** Plataforma publicitaria según los IDs de clic o la UTM. */
export function adPlatformFor(
  clickIds: ClickIds = {},
  utm: Utm = {},
): "meta" | "google" | "tiktok" | null {
  if (clickIds.fbclid || clickIds.ctwa_clid) return "meta";
  if (clickIds.gclid || clickIds.gbraid || clickIds.wbraid) return "google";
  if (clickIds.ttclid) return "tiktok";
  const source = utm.utm_source?.toLowerCase() ?? "";
  if (/(meta|facebook|instagram|fb|ig)/.test(source)) return "meta";
  if (/(google|adwords)/.test(source)) return "google";
  if (/tiktok/.test(source)) return "tiktok";
  return null;
}

export type TrackInput = {
  orgId: string;
  propertyId?: string | null;
  name: EventName;
  dedupKey: string;
  source: EventSource;
  guestId?: string | null;
  anonymousId?: string | null;
  occurredAt?: string;
  channel?: string | null;
  utm?: Utm;
  clickIds?: ClickIds;
  valueCents?: number | null;
  currency?: "ARS" | "USD" | null;
  confidence?: Confidence;
  /** Id del anuncio o campaña cuando viene de la plataforma (por ejemplo el referral de WhatsApp). */
  adId?: string | null;
  campaignId?: string | null;
  properties?: Record<string, Json | undefined>;
};

function clean<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(o).filter(
      ([, v]) => v !== undefined && v !== null && v !== "",
    ),
  ) as Partial<T>;
}

/** Arma la fila de `events` (sin escribir). Útil para lotes. */
export function eventRow(
  input: TrackInput,
): Database["public"]["Tables"]["events"]["Insert"] {
  if (!(EVENT_NAMES as readonly string[]).includes(input.name))
    throw new Error(`Evento no permitido: ${input.name}`);
  const clickIds = clean(input.clickIds ?? {});
  const utm = clean(input.utm ?? {});
  return {
    org_id: input.orgId,
    property_id: input.propertyId ?? null,
    guest_id: input.guestId ?? null,
    anonymous_id: input.anonymousId ?? null,
    name: input.name,
    occurred_at: input.occurredAt ?? new Date().toISOString(),
    source: input.source,
    channel: input.channel ?? null,
    ad_platform: adPlatformFor(clickIds, utm),
    campaign_id: input.campaignId ?? utm.utm_campaign ?? null,
    ad_id: input.adId ?? utm.utm_content ?? null,
    utm,
    click_ids: clickIds,
    value_cents: input.valueCents ?? null,
    currency: input.currency ?? null,
    confidence: input.confidence ?? confidenceFor(input.source, clickIds),
    dedup_key: input.dedupKey.slice(0, 200),
    properties: clean(input.properties ?? {}) as {
      [key: string]: Json | undefined;
    },
  };
}

/** Guarda eventos. Si la clave ya existe no duplica (un reintento no suma dos veces). */
export async function track(
  db: Db,
  inputs: TrackInput | TrackInput[],
): Promise<void> {
  const rows = (Array.isArray(inputs) ? inputs : [inputs]).map(eventRow);
  if (rows.length === 0) return;
  const { error } = await db
    .from("events")
    .upsert(rows, { onConflict: "org_id,dedup_key", ignoreDuplicates: true });
  if (error) throw error;
}

/** Pasa a la ficha los eventos anónimos de esa visita web que todavía no tenían huésped. */
export async function attachAnonymousEvents(
  db: Db,
  orgId: string,
  anonymousId: string,
  guestId: string,
) {
  const { error } = await db
    .from("events")
    .update({ guest_id: guestId })
    .eq("org_id", orgId)
    .eq("anonymous_id", anonymousId)
    .is("guest_id", null);
  if (error) throw error;
}
