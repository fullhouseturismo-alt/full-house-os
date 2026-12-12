// Mercado Pago simulado (MP_MODE=mock o integración del alojamiento en modo mock): el link de
// seña es una página propia (/r/pago/{quoteId}) con un botón que corre el mismo flujo de seña que
// el webhook real. No sale nada hacia Mercado Pago.
import type { CreateOrderInput } from "./client";
import type { MpOrder } from "./types";

export function mockCheckoutUrl(appBase: string, quoteId: string): string {
  return `${appBase}/r/pago/${quoteId}`;
}

export function mockCreateOrder(
  appBase: string,
  input: CreateOrderInput,
): MpOrder {
  return {
    id: `MOCK-${input.externalReference}`,
    status: "created",
    external_reference: input.externalReference,
    total_amount: input.amount,
    checkout_url: mockCheckoutUrl(appBase, input.externalReference),
    currency: "ARS",
    transactions: { payments: [] },
  };
}
