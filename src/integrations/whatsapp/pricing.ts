// Precios de WhatsApp por mensaje (USD), con fecha de vigencia. Fuente: docs/INTEGRACIONES.md.
// Servicio y utility para Argentina son PROXY (tabla de SleekFlow); las reglas de gratuidad
// son VERIFICADO en la documentación de Meta. El motor de contacto lee los valores de acá.

export type PricingCategory =
  "service" | "utility" | "marketing" | "free_entry" | "free_tier";

type PriceTable = {
  from: string; // vigente desde (UTC)
  country: string;
  usd: { service: number; utility: number; marketing: number };
  freeServicePerMonth: number;
  confidence: "verified" | "proxy";
};

export const PRICE_TABLES: PriceTable[] = [
  {
    from: "2026-10-01T00:00:00Z",
    country: "AR",
    usd: { service: 0.026, utility: 0.0299, marketing: 0.07107 },
    freeServicePerMonth: 1000,
    confidence: "proxy",
  },
];

/** Horas de la ventana de servicio y días de la ventana de entrada gratuita (anuncio de clic a WhatsApp). */
export const SERVICE_WINDOW_HOURS = 24;
export const FREE_ENTRY_DAYS = 7;

export function priceTable(country = "AR", at: Date = new Date()): PriceTable {
  const options = PRICE_TABLES.filter(
    (t) => t.country === country && new Date(t.from) <= at,
  ).sort((a, b) => b.from.localeCompare(a.from));
  return options[0] ?? PRICE_TABLES[0]!;
}

/** Costo en micro dólares (1 USD = 1.000.000) de un mensaje de esa categoría. */
export function costMicros(
  category: PricingCategory,
  country = "AR",
  at: Date = new Date(),
): number {
  if (category === "free_entry" || category === "free_tier") return 0;
  return Math.round(priceTable(country, at).usd[category] * 1_000_000);
}
