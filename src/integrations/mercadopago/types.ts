// Formas de lo que entra desde Mercado Pago (API de Orders de Checkout Pro y webhooks), validadas
// con zod. Solo se declaran los campos que usamos; el resto pasa sin tocar.
import { z } from "zod";

export const MpOrderPaymentSchema = z
  .object({
    id: z.string(),
    amount: z.string().nullish(),
    paid_amount: z.string().nullish(),
    status: z.string(),
    status_detail: z.string().nullish(),
    payment_method: z
      .object({ id: z.string().nullish(), type: z.string().nullish() })
      .loose()
      .nullish(),
    reference: z.object({ id: z.string().nullish() }).loose().nullish(),
  })
  .loose();
export type MpOrderPayment = z.infer<typeof MpOrderPaymentSchema>;

export const MpOrderSchema = z
  .object({
    id: z.string(),
    status: z.string(),
    status_detail: z.string().nullish(),
    external_reference: z.string().nullish(),
    total_amount: z.string().nullish(),
    total_paid_amount: z.string().nullish(),
    checkout_url: z.string().nullish(),
    currency: z.string().nullish(),
    country_code: z.string().nullish(),
    last_updated_date: z.string().nullish(),
    transactions: z
      .object({ payments: z.array(MpOrderPaymentSchema).default([]) })
      .loose()
      .nullish(),
  })
  .loose();
export type MpOrder = z.infer<typeof MpOrderSchema>;

/** Cuerpo de la notificación. Solo sirve como puntero: el dato real se consulta a la API. */
export const MpWebhookBodySchema = z
  .object({
    id: z.union([z.string(), z.number()]).nullish(),
    type: z.string().nullish(),
    action: z.string().nullish(),
    live_mode: z.boolean().nullish(),
    data: z
      .object({ id: z.union([z.string(), z.number()]).nullish() })
      .loose()
      .nullish(),
  })
  .loose();
export type MpWebhookBody = z.infer<typeof MpWebhookBodySchema>;

/** Error de la API con el cuerpo que devolvió (para Sentry), sin el token. */
export class MercadoPagoError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly body?: unknown,
  ) {
    super(message);
    this.name = "MercadoPagoError";
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/** "1234.50" → 123450. Sin float: se parte el texto. */
export function decimalToCents(value: string | null | undefined): number {
  if (!value) return 0;
  const m = /^(-?)(\d+)(?:\.(\d{1,2})\d*)?$/.exec(value.trim());
  if (!m) throw new MercadoPagoError(`Monto inválido: ${value}`);
  const cents = Number(m[2]) * 100 + Number((m[3] ?? "").padEnd(2, "0"));
  return m[1] ? -cents : cents;
}

/** 123450 → "1234.50". */
export function centsToDecimal(cents: number): string {
  if (!Number.isInteger(cents))
    throw new Error("Los montos van en centavos enteros");
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}
