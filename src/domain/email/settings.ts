// Datos de email de cada alojamiento (properties.settings.email) y la marca con la que sale el email.
import { z } from "zod";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";

const EmailSettings = z.object({
  /** Dirección postal del pie: identifica a quien manda. */
  address: z.string().trim().max(200).catch("").default(""),
  /** El alta desde la web se confirma con un email. */
  double_opt_in: z.boolean().catch(true).default(true),
});
export type EmailSettings = z.infer<typeof EmailSettings>;

const section = (settings: unknown, key: string) => {
  const v =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>)[key]
      : null;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
};

export const emailSettings = (settings: unknown): EmailSettings =>
  EmailSettings.parse(section(settings, "email"));

export type EmailBrand = {
  hotel: string;
  color: string;
  logoPath: string | null;
  /** Quién manda: razón social, CUIT y dirección. */
  legal: string[];
  bookingPath: string | null;
  whatsapp: string;
};

export function emailBrand(p: {
  name: string;
  slug: string;
  city: string | null;
  province: string | null;
  settings: unknown;
}): EmailBrand {
  const engine = bookingEngineSettings(p.settings);
  const fiscal = section(p.settings, "fiscal");
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const company = [
    text(fiscal.razon_social),
    text(fiscal.cuit) && `CUIT ${text(fiscal.cuit)}`,
  ].filter(Boolean);
  const place = [p.city, p.province].filter(Boolean).join(", ");
  const address = emailSettings(p.settings).address;
  return {
    hotel: p.name,
    color: engine.color,
    logoPath: engine.logo_path,
    legal: [company.join(", "), address || place].filter(Boolean),
    bookingPath: engine.enabled ? `/r/${p.slug}` : null,
    whatsapp: engine.whatsapp,
  };
}
