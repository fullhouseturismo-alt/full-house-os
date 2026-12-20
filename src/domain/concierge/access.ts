// Entrada desde el QR de la unidad. El QR está pegado en la cabaña y lo puede haber fotografiado
// cualquiera, así que antes de abrir la estadía se pide el apellido de la reserva, con pocos intentos.

const plain = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Partes de apellido que solas no identifican a nadie ("de la Fuente"). */
const PARTICLES = new Set([
  "de",
  "del",
  "la",
  "las",
  "los",
  "di",
  "da",
  "van",
  "von",
  "san",
]);

export type StayName = { lastName: string | null; displayName: string | null };

/** ¿Lo escrito es un apellido de la estadía? Acepta uno de los dos de un apellido compuesto. */
export function surnameMatches(typed: string, people: StayName[]): boolean {
  const t = plain(typed);
  if (t.length < 2) return false;
  return people.some((p) => {
    // Sin apellido cargado (pasa con las OTA) se usa el nombre visible, sin la primera palabra.
    const words = plain(p.displayName ?? "").split(" ");
    const last =
      plain(p.lastName ?? "") ||
      (words.length > 1 ? words.slice(1).join(" ") : "");
    if (!last) return false;
    if (t === last) return true;
    return last
      .split(" ")
      .some((w) => w === t && w.length >= 2 && !PARTICLES.has(w));
  });
}

/** Cortes: por teléfono y por unidad, para que nadie pruebe apellidos de a cientos. */
export const ATTEMPTS = {
  minutes: 15,
  perDevice: 5,
  perUnit: 20,
} as const;
