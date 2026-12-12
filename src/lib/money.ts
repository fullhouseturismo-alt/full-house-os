// Plata: siempre entero en centavos + moneda (ARS o USD). Nunca float para guardar.
// Este archivo solo formatea y convierte para mostrar y para leer lo que escribe el usuario.

export type Currency = "ARS" | "USD";
export type Cents = number | bigint;

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: Currency, decimals: number): Intl.NumberFormat {
  const key = `${currency}-${decimals}`;
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatters.set(key, f);
  }
  return f;
}

function toBigInt(cents: Cents): bigint {
  if (typeof cents === "bigint") return cents;
  if (!Number.isInteger(cents)) {
    throw new Error("Los montos van en centavos enteros");
  }
  return BigInt(cents);
}

/**
 * Formatea centavos como plata argentina: "$ 12.345" o "US$ 1.234,50".
 * Por defecto muestra centavos solo si el monto los tiene.
 */
export function formatMoney(
  cents: Cents,
  currency: Currency = "ARS",
  options: { cents?: "auto" | "always" | "never" } = {},
): string {
  const value = toBigInt(cents);
  const mode = options.cents ?? "auto";
  const hasCents = value % 100n !== 0n;
  const decimals = mode === "always" || (mode === "auto" && hasCents) ? 2 : 0;
  const whole = value / 100n;
  const rest = value % 100n;
  // Number alcanza hasta 90 billones de pesos sin perder precisión.
  const amount = Number(whole) + Number(rest) / 100;
  return formatter(currency, decimals).format(amount).replace(/ /g, " ");
}

/**
 * Lee un monto escrito a la argentina ("12.345,67", "$ 1.500", "1500") y devuelve centavos.
 * Devuelve null si no es un número válido.
 */
export function parseMoneyToCents(input: string): bigint | null {
  const clean = input.replace(/US\$|\$|\s/g, "");
  if (!/^-?\d{1,3}(\.\d{3})*(,\d{1,2})?$|^-?\d+(,\d{1,2})?$/.test(clean)) {
    return null;
  }
  const negative = clean.startsWith("-");
  const [intPart, decPart = ""] = clean.replace("-", "").replace(/\./g, "").split(",");
  const cents = BigInt(intPart) * 100n + BigInt(decPart.padEnd(2, "0"));
  return negative ? -cents : cents;
}

/** Centavos como texto para un campo editable, sin símbolo: "150.000" o "150.000,50". */
export function centsToInput(cents: number): string {
  const hasCents = cents % 100 !== 0;
  return new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
