// Cliente HTTP de Mercado Pago (API de Orders, Checkout Pro). Sin SDK: fetch directo, inyectable
// para los tests. Reintenta con espera exponencial ante 429 y errores 5xx, respeta Retry-After y
// nunca deja el token en los mensajes de error.
import { createHash } from "node:crypto";
import {
  MercadoPagoError,
  MpOrderSchema,
  type FetchLike,
  type MpOrder,
} from "./types";

export const MP_API = "https://api.mercadopago.com";

export type ClientOptions = {
  fetch?: FetchLike;
  /** Espera base entre reintentos, en milisegundos (los tests usan 0). */
  backoffMs?: number;
  retries?: number;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(
  token: string,
  path: string,
  init: RequestInit,
  opts: ClientOptions,
): Promise<unknown> {
  const doFetch = opts.fetch ?? ((u: string, i?: RequestInit) => fetch(u, i));
  const retries = opts.retries ?? 3;
  const base = opts.backoffMs ?? 400;
  let lastError: MercadoPagoError | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res: Response;
    try {
      res = await doFetch(`${MP_API}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          accept: "application/json",
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      lastError = new MercadoPagoError(
        `Sin respuesta de Mercado Pago: ${err instanceof Error ? err.message : String(err)}`,
      );
      if (attempt < retries) await sleep(base * 2 ** attempt);
      continue;
    }
    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text.slice(0, 500);
    }
    if (res.ok) return body;
    lastError = new MercadoPagoError(
      `Mercado Pago respondió ${res.status} en ${init.method ?? "GET"} ${path.replace(/\/[A-Z0-9]{20,}$/i, "/:id")}`,
      res.status,
      body,
    );
    const retriable = res.status === 429 || res.status >= 500;
    if (!retriable || attempt === retries) break;
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(
      Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 10_000)
        : base * 2 ** attempt,
    );
  }
  throw lastError ?? new MercadoPagoError("Error desconocido de Mercado Pago");
}

/** Clave de idempotencia estable (formato UUID): reintentar no crea otra orden. */
export function idempotencyKey(seed: string): string {
  const h = createHash("sha256").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Duración ISO 8601 desde ahora hasta `until`. Con menos de una hora va al segundo, para no pasarse. */
export function isoDurationUntil(until: Date, now: Date = new Date()): string {
  const seconds = Math.max(
    1,
    Math.floor((until.getTime() - now.getTime()) / 1000),
  );
  if (seconds < 3600) {
    const s = seconds % 60;
    const min = Math.floor(seconds / 60);
    return `PT${min ? `${min}M` : ""}${s ? `${s}S` : ""}`;
  }
  const minutes = Math.ceil(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}`;
}

export type CreateOrderInput = {
  externalReference: string;
  title: string;
  description: string;
  amount: string;
  expiresAt: Date;
  successUrl: string;
  failureUrl: string;
  pendingUrl: string;
  idempotencySeed: string;
};

/** POST /v1/orders (Checkout Pro: type online, processing_mode manual). */
export async function createOrder(
  token: string,
  input: CreateOrderInput,
  opts: ClientOptions = {},
): Promise<MpOrder> {
  const body = {
    type: "online",
    processing_mode: "manual",
    total_amount: input.amount,
    external_reference: input.externalReference,
    description: input.description.slice(0, 250),
    expiration_time: isoDurationUntil(input.expiresAt),
    items: [
      {
        title: input.title.slice(0, 250),
        unit_price: input.amount,
        quantity: 1,
      },
    ],
    config: {
      online: {
        success_url: input.successUrl,
        failure_url: input.failureUrl,
        pending_url: input.pendingUrl,
        auto_return: "approved",
      },
    },
  };
  const raw = await call(
    token,
    "/v1/orders",
    {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "X-Idempotency-Key": idempotencyKey(input.idempotencySeed) },
    },
    opts,
  );
  const parsed = MpOrderSchema.safeParse(raw);
  if (!parsed.success || !parsed.data.checkout_url)
    throw new MercadoPagoError(
      "Respuesta inesperada al crear la orden",
      200,
      raw,
    );
  return parsed.data;
}

/** GET /v1/orders/{id}: el estado real de la orden y sus pagos. */
export async function getOrder(
  token: string,
  orderId: string,
  opts: ClientOptions = {},
): Promise<MpOrder> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(orderId))
    throw new MercadoPagoError("Id de orden inválido");
  const raw = await call(
    token,
    `/v1/orders/${orderId}`,
    { method: "GET" },
    opts,
  );
  const parsed = MpOrderSchema.safeParse(raw);
  if (!parsed.success)
    throw new MercadoPagoError(
      "Respuesta inesperada al consultar la orden",
      200,
      raw,
    );
  return parsed.data;
}
