// Valor esperado de un contacto (docs/MOTOR-CONTACTO.md): probabilidad de reserva por fuente y canal,
// que arranca con reglas (HIPÓTESIS, editables por hotel en contact_policies.probability_rules) y se
// corrige con lo aprendido (Beta en contact_learning). El margen es la tarifa media de una reserva
// directa del hotel (o del segmento, si hay datos). Todo en centavos de la moneda del hotel.
import type { ContactChannel, ContactSource } from "./decide";

/** Probabilidad base de que un contacto termine en reserva, por fuente (HIPÓTESIS). */
export const BASE_PROBABILITY: Record<ContactSource, number> = {
  quote_followup: 0.08,
  abandoned_booking: 0.1,
  campaign: 0.01,
  gap_fill: 0.015,
  reactivation: 0.01,
  journey: 0.03,
};

/** Cuánto rinde cada canal contra el email (HIPÓTESIS). */
export const CHANNEL_FACTOR: Record<ContactChannel, number> = {
  whatsapp_session: 2,
  email: 1,
  whatsapp_invite: 0.8,
  retargeting: 0.3,
  whatsapp_template_marketing: 1.5,
  whatsapp_template_utility: 1.5,
};

/** Peso de la regla frente a lo aprendido: equivale a 20 contactos observados. */
const PRIOR_WEIGHT = 20;

export type ProbabilityRules = {
  base?: Partial<Record<ContactSource, number>>;
  channel?: Partial<Record<ContactChannel, number>>;
};

export type Learning = { alpha: number; beta: number };

const clamp = (n: number) => Math.min(0.95, Math.max(0, n));

/** Probabilidad de reserva para una fuente y un canal, con reglas del hotel y aprendizaje Beta. */
export function probabilityFor(
  source: ContactSource,
  channel: ContactChannel,
  rules: ProbabilityRules = {},
  learning?: Learning | null,
): number {
  const base = rules.base?.[source] ?? BASE_PROBABILITY[source];
  const factor = rules.channel?.[channel] ?? CHANNEL_FACTOR[channel];
  const prior = clamp(base * factor);
  if (!learning) return prior;
  // alpha y beta arrancan en 1 (sin datos): lo observado es lo que pasa de 1.
  const hits = Math.max(0, learning.alpha - 1);
  const misses = Math.max(0, learning.beta - 1);
  return clamp((prior * PRIOR_WEIGHT + hits) / (PRIOR_WEIGHT + hits + misses));
}

/** Centavos de la moneda del hotel por dólar (ARS usa FX_USD_ARS, HIPÓTESIS hasta tener cotización diaria). */
export function centsPerUsd(currency: string): number {
  if (currency === "USD") return 100;
  const fx = Number(process.env.FX_USD_ARS);
  return (Number.isFinite(fx) && fx > 0 ? fx : 1450) * 100;
}

/** Costo del canal (micro dólares) pasado a centavos del hotel. */
export function costCents(costMicros: number, perUsd: number): number {
  return Math.round((costMicros / 1_000_000) * perUsd);
}

/** valor esperado = probabilidad × margen − costo, en centavos. */
export function expectedValueCents(
  probability: number,
  marginCents: number,
  costInCents: number,
): number {
  return Math.round(probability * marginCents - costInCents);
}

/** Margen por defecto si el hotel no tiene reservas ni lo cargó: ARS 150.000 (HIPÓTESIS). */
export const DEFAULT_MARGIN_CENTS: Record<string, number> = {
  ARS: 15_000_000,
  USD: 10_000,
};
