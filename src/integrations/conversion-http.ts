// Pedido HTTP común a los adaptadores de conversiones. No reintenta: eso lo hace el outbox.
// Los errores nunca incluyen la dirección, porque en GA4 la clave viaja ahí.
import type { SendOutcome } from "@/domain/conversions/dispatch";
import type { Json } from "@/lib/supabase/database.types";

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export async function postJson(
  doFetch: FetchLike,
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: Json }> {
  let res: Response;
  try {
    res = await doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error("La plataforma no respondió");
  }
  const text = await res.text();
  try {
    return {
      status: res.status,
      body: text ? (JSON.parse(text) as Json) : null,
    };
  } catch {
    return { status: res.status, body: text.slice(0, 500) };
  }
}

/** 429 y 5xx son pasajeros; el resto hay que corregirlo. */
export const isTransient = (status: number) => status === 429 || status >= 500;

export const rejected = (
  error: string,
  retryable: boolean,
  response?: Json,
): SendOutcome => ({ status: "rejected", retryable, error, response });

export const skipped = (reason: string): SendOutcome => ({
  status: "skipped",
  reason,
});

/** Lo que se muestra cuando no hay ningún dato que la plataforma pueda reconocer. */
export const NO_MATCH = "Sin datos para reconocer a la persona";

export const ageDays = (eventTime: string, now: Date) =>
  (now.getTime() - Date.parse(eventTime)) / 86_400_000;
