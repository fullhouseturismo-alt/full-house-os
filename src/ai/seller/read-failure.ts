// Qué le dice el vendedor al huésped cuando no se pudo leer un precio, la disponibilidad o un saldo.
// Es un texto fijo, sin pasar por la IA: no puede inventar un número. La conversación pasa a una persona.
import { ReadError } from "@/lib/supabase/strict-reads";

export type ReadFailure = "price" | "data";

/** Lecturas de las que sale el precio o la disponibilidad. */
const PRICE_SOURCES = new Set([
  "availability",
  "channel_adjustments",
  "inventory_blocks",
  "offers",
  "payment_price_rules",
  "quotes",
  "rate_plans",
  "rates",
  "restrictions",
  "unit_types",
]);

/** Qué tipo de dato faltó, o null si el error no es de lectura. */
export function readFailure(error: unknown): ReadFailure | null {
  if (!(error instanceof ReadError)) return null;
  return PRICE_SOURCES.has(error.source) ? "price" : "data";
}

type Lang = "es" | "en" | "pt";

const TEXT: Record<Lang, Record<ReadFailure, string>> = {
  es: {
    price:
      "Te confirmo el precio en unos minutos. Ya le pasé tu consulta a alguien del equipo, que te escribe por acá.",
    data: "Te lo confirmo en unos minutos. Ya le pasé tu consulta a alguien del equipo, que te escribe por acá.",
  },
  en: {
    price:
      "I'll confirm the price in a few minutes. I've passed your question to someone on the team, who will write to you here.",
    data: "I'll confirm that in a few minutes. I've passed your question to someone on the team, who will write to you here.",
  },
  pt: {
    price:
      "Confirmo o preço em alguns minutos. Já passei sua consulta para alguém da equipe, que vai escrever por aqui.",
    data: "Confirmo isso em alguns minutos. Já passei sua consulta para alguém da equipe, que vai escrever por aqui.",
  },
};

const WORDS: Record<Exclude<Lang, "es">, RegExp> = {
  en: /\b(the|is|are|do|you|your|for|have|how|much|and|we|would|price|room|from|available|hello|hi|please|thanks)\b/g,
  pt: /(?<![\p{L}])(você|vocês|voce|voces|tem|têm|quanto|custa|não|nao|uma|um|preço|preco|obrigado|obrigada|olá|ola|bom|diária|diaria|pra|com|dois|duas|são|fica)(?![\p{L}])/gu,
};

/** Idioma del huésped por las palabras que usa. Ante la duda, castellano. */
export function guestLang(text: string): Lang {
  const t = text.toLowerCase();
  const n = (l: "en" | "pt") => new Set(t.match(WORDS[l]) ?? []).size;
  const [en, pt] = [n("en"), n("pt")];
  if (Math.max(en, pt) < 2) return "es";
  return en >= pt ? "en" : "pt";
}

export const failureText = (kind: ReadFailure, guestText: string): string =>
  TEXT[guestLang(guestText)][kind];
