// Normaliza teléfonos y emails para que la misma persona escrita de distintas formas
// termine siempre en la misma ficha. Los números argentinos quedan en formato celular
// de WhatsApp (+549 + característica + número), que es como llegan los mensajes.
import { createHash } from "node:crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

/** Devuelve el teléfono en E.164 (+5493511234567) o null si no parece un teléfono. */
export function normalizePhone(
  raw: string | null | undefined,
  defaultCountry: "AR" = "AR",
): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/[^\d+]/g, "");
  if (cleaned.replace(/\D/g, "").length < 8) return null;

  // Sin "+" pero ya con código de país (como el wa_id de WhatsApp: 5493511234567).
  const withPlus =
    !cleaned.startsWith("+") && /^54\d{10,11}$/.test(cleaned)
      ? `+${cleaned}`
      : cleaned;
  const parsed = parsePhoneNumberFromString(withPlus, defaultCountry);
  if (!parsed) return null;

  if (parsed.countryCallingCode === "54") {
    let national = parsed.nationalNumber.toString();
    if (national.length === 11 && national.startsWith("9"))
      national = national.slice(1);
    // "15 1234 5678" sin característica: no se puede saber de qué ciudad es.
    if (
      national.length !== 10 ||
      national.startsWith("15") ||
      national.startsWith("0")
    )
      return null;
    return `+549${national}`;
  }
  return parsed.isPossible() ? parsed.number : null;
}

/** Email en minúsculas y sin espacios, o null si no es un email. */
export function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const email = raw.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null;
}

/**
 * Hash SHA-256 en hexadecimal, como lo piden Meta, Google y TikTok:
 * teléfono solo con dígitos (sin "+") y email en minúsculas.
 */
export function hashIdentity(kind: string, value: string): string {
  const base =
    kind === "phone" || kind === "wa_id"
      ? value.replace(/\D/g, "")
      : value.trim().toLowerCase();
  return createHash("sha256").update(base).digest("hex");
}
