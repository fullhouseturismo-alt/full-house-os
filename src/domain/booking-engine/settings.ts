// Configuración de la web de reservas de cada alojamiento (properties.settings.booking_engine):
// si está publicada, colores, beneficio por reservar directo, dominio propio y textos traducidos.
import { z } from "zod";

export const LANGS = ["es", "en", "pt"] as const;
export type Lang = (typeof LANGS)[number];

export const langFrom = (v: unknown): Lang =>
  LANGS.find(
    (l) =>
      l ===
      String(v ?? "")
        .slice(0, 2)
        .toLowerCase(),
  ) ?? "es";

export const HOSTNAME =
  /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const text = (max: number) => z.string().trim().max(max).catch("").default("");

export const BookingEngineSettings = z.object({
  enabled: z.boolean().catch(false).default(false),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .catch("#1f4d3a")
    .default("#1f4d3a"),
  logo_path: z.string().max(300).nullable().catch(null).default(null),
  tagline: text(200),
  /** Regalo por reservar directo. Nunca es una baja de precio. */
  benefit: text(160),
  /** Teléfono para dudas, con código de país. */
  whatsapp: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/)
    .or(z.literal(""))
    .catch("")
    .default(""),
  domain: z.string().regex(HOSTNAME).or(z.literal("")).catch("").default(""),
  meta_pixel_id: z
    .string()
    .regex(/^\d{5,20}$/)
    .or(z.literal(""))
    .catch("")
    .default(""),
  tiktok_pixel_code: z
    .string()
    .regex(/^[A-Z0-9]{10,40}$/)
    .or(z.literal(""))
    .catch("")
    .default(""),
  ga4_measurement_id: z
    .string()
    .regex(/^G-[A-Z0-9]{4,20}$/)
    .or(z.literal(""))
    .catch("")
    .default(""),
  /** Texto en castellano -> traducciones. Si el texto cambia, vuelve a verse en castellano. */
  translations: z
    .record(z.string(), z.object({ en: z.string(), pt: z.string() }))
    .catch({})
    .default({}),
});
export type BookingEngineSettings = z.infer<typeof BookingEngineSettings>;

export function bookingEngineSettings(
  settings: unknown,
): BookingEngineSettings {
  const raw =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).booking_engine
      : null;
  return BookingEngineSettings.parse(raw && typeof raw === "object" ? raw : {});
}

/** Texto cargado por el hotel en el idioma pedido (o en castellano si falta la traducción). */
export function hotelText(
  s: Pick<BookingEngineSettings, "translations">,
  lang: Lang,
  value: string | null | undefined,
): string {
  const v = value?.trim() ?? "";
  return lang === "es" ? v : s.translations[v]?.[lang] || v;
}

/** Blanco o negro, lo que mejor se lea sobre el color del hotel (contraste WCAG). */
export function readableOn(hex: string): "#ffffff" | "#111111" {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.0555 ? "#ffffff" : "#111111";
}
