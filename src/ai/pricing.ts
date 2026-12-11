// Precio de cada modelo de Claude en millonésimas de dólar por token (USD por millón de tokens
// = micros por token). Fuente: tabla de precios de Anthropic, revisada el 11/12/2026.
// Escribir en caché cuesta 1,25 veces la entrada (caché de 5 minutos); leer de caché, lo indicado.

export type ModelPrice = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export const MODEL_PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
  },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
  },
};

/** Si el modelo no está en la tabla se cobra como Opus, para no subestimar. */
export function priceFor(model: string): ModelPrice {
  return MODEL_PRICES[model] ?? MODEL_PRICES["claude-opus-5-5"]!;
}

export type TokenUsage = {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

/** Costo en millonésimas de dólar (entero). */
export function costMicros(model: string, usage: TokenUsage): number {
  const p = priceFor(model);
  return Math.round(
    usage.input_tokens * p.input +
      usage.output_tokens * p.output +
      (usage.cache_read_input_tokens ?? 0) * p.cacheRead +
      (usage.cache_creation_input_tokens ?? 0) * p.cacheWrite,
  );
}
