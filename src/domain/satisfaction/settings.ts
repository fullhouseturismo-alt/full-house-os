// Pedido de reseña de cada alojamiento (properties.settings.satisfaction): el link de Google y a
// quién se le pide. Por decisión de Matías (21/12/2026) arranca en quienes ponen 9 o 10.
import { z } from "zod";

/** Links que abren la reseña o la ficha en Google. */
export function isGoogleUrl(v: string): boolean {
  try {
    const u = new URL(v);
    return (
      u.protocol === "https:" &&
      /(^|\.)(google\.[a-z.]{2,6}|g\.page|goo\.gl)$/.test(u.hostname)
    );
  } catch {
    return false;
  }
}

export const SatisfactionSettings = z.object({
  review_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || isGoogleUrl(v))
    .catch("")
    .default(""),
  review_audience: z
    .enum(["promoters", "all"])
    .catch("promoters")
    .default("promoters"),
});
export type SatisfactionSettings = z.infer<typeof SatisfactionSettings>;

export function satisfactionSettings(settings: unknown): SatisfactionSettings {
  const raw =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).satisfaction
      : null;
  return SatisfactionSettings.parse(raw && typeof raw === "object" ? raw : {});
}

/** Link de reseña para esta respuesta, o null si no corresponde pedirla. */
export function reviewLinkFor(
  s: SatisfactionSettings,
  nps: number | null,
): string | null {
  if (!s.review_url || nps === null) return null;
  return s.review_audience === "all" || nps >= 9 ? s.review_url : null;
}
