// Qué evento nuestro sale con qué nombre en cada plataforma. Es la misma tabla que está en
// docs/INTEGRACIONES.md ("Mapa de eventos hacia plataformas"): si cambia una, cambia la otra.
import type { Database } from "@/lib/supabase/database.types";

export type OutboxKind = Database["public"]["Enums"]["outbox_kind"];

export const CONVERSION_EVENTS = [
  "lead_qualified",
  "quote_sent",
  "booking_started",
  "deposit_paid",
] as const;
export type ConversionEvent = (typeof CONVERSION_EVENTS)[number];

/** Meta primero, siempre. */
export const PLATFORMS = ["meta", "google", "tiktok", "ga4"] as const;
export type Platform = (typeof PLATFORMS)[number];

type Names = {
  metaWeb: string;
  /** Meta acepta una lista cerrada de nombres para mensajería. null: no aplica. */
  metaMessaging: string | null;
  /** Qué acción de conversión de Google Ads se usa. null: no se envía. */
  google: "lead" | "deposit" | null;
  tiktok: string;
  ga4: string;
};

export const MAPPING: Record<ConversionEvent, Names> = {
  lead_qualified: {
    metaWeb: "Lead",
    metaMessaging: "LeadSubmitted",
    google: "lead",
    tiktok: "SubmitForm",
    ga4: "generate_lead",
  },
  quote_sent: {
    metaWeb: "InitiateCheckout",
    metaMessaging: "InitiateCheckout",
    google: null,
    tiktok: "InitiateCheckout",
    ga4: "begin_checkout",
  },
  booking_started: {
    metaWeb: "InitiateCheckout",
    metaMessaging: null,
    google: null,
    tiktok: "InitiateCheckout",
    ga4: "begin_checkout",
  },
  deposit_paid: {
    metaWeb: "Purchase",
    metaMessaging: "Purchase",
    google: "deposit",
    tiktok: "Purchase",
    ga4: "purchase",
  },
};

/** Nombre de las acciones que se crean en la cuenta de Google Ads del hotel. */
export const GOOGLE_ACTION_NAME = {
  lead: "FH Lead calificado",
  deposit: "FH Seña pagada",
} as const;

const EVENT_PREFIX: Record<ConversionEvent, string> = {
  lead_qualified: "lead",
  quote_sent: "quote",
  booking_started: "booking_started",
  deposit_paid: "deposit",
};

/** El mismo id en el píxel del navegador y en el servidor: así la plataforma cuenta una sola. */
export const conversionEventId = (event: ConversionEvent, sourceId: string) =>
  `${EVENT_PREFIX[event]}:${sourceId}`;

/** Una fila por plataforma, evento y oportunidad o cotización. Repetir no duplica. */
export const conversionDedupKey = (
  platform: Platform,
  event: ConversionEvent,
  sourceId: string,
) => `${platform}:${event}:${sourceId}`;

/** A dónde va cada evento. `fromAd`: la charla de WhatsApp empezó en un anuncio (trae ctwa_clid). */
export function targetsFor(
  event: ConversionEvent,
  opts: { fromAd: boolean },
): { platform: Platform; kind: OutboxKind }[] {
  const m = MAPPING[event];
  return [
    {
      platform: "meta",
      kind:
        opts.fromAd && m.metaMessaging
          ? "meta_capi_messaging"
          : "meta_capi_web",
    },
    ...(m.google
      ? [{ platform: "google", kind: "google_click_conversion" } as const]
      : []),
    { platform: "tiktok", kind: "tiktok_event" },
    { platform: "ga4", kind: "ga4_event" },
  ];
}

export const CONVERSION_KINDS = [
  "meta_capi_web",
  "meta_capi_messaging",
  "google_click_conversion",
  "google_enhanced_conversion",
  "tiktok_event",
  "ga4_event",
] as const satisfies readonly OutboxKind[];

export function platformOf(kind: string): Platform | null {
  if (kind.startsWith("meta_capi")) return "meta";
  if (
    kind === "google_click_conversion" ||
    kind === "google_enhanced_conversion"
  )
    return "google";
  if (kind === "tiktok_event") return "tiktok";
  return kind === "ga4_event" ? "ga4" : null;
}
