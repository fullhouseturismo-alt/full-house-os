// Respuesta al pulso por WhatsApp: el botón elegido o un número del 1 al 5 escrito a mano, con o sin
// comentario. "2 toallas por favor" no es una respuesta: ante la duda, sigue como mensaje común.
export const PULSE_CHOICES = [
  { score: 1, label: "Muy mal" },
  { score: 2, label: "Mal" },
  { score: 3, label: "Más o menos" },
  { score: 4, label: "Bien" },
  { score: 5, label: "Muy bien" },
] as const;

export const pulseButtons = () =>
  PULSE_CHOICES.map((c) => ({
    id: `pulse:${c.score}`,
    title: `${c.score}: ${c.label}`,
  }));

export function parsePulse(
  text: string | null,
  replyId?: string | null,
): { score: number; comment: string } | null {
  const picked = /^pulse:([1-5])$/.exec(replyId ?? "");
  if (picked) return { score: Number(picked[1]), comment: "" };
  const m =
    /^\s*(?:un\s+)?([1-5])(?:\s*(?:de|\/)\s*5)?\s*(?:$|[!\s\p{Extended_Pictographic}\ufe0f]+$|[.,:;\n-]\s*([\s\S]*)$)/iu.exec(
      text ?? "",
    );
  if (!m) return null;
  const rest = (m[2] ?? "").trim();
  // "4.5" o "2-3": no es una nota clara.
  if (/^\d/.test(rest)) return null;
  const isLabel = PULSE_CHOICES.some(
    (c) => c.label.toLowerCase() === rest.toLowerCase(),
  );
  return { score: Number(m[1]), comment: isLabel ? "" : rest };
}
