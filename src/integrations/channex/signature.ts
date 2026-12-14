// Autenticidad de los avisos de Channex. Dos formas, las dos con CHANNEX_WEBHOOK_SECRET:
// 1) Webhook firmado (is_signed): x-hmac-timestamp (segundos Unix) y x-hmac-signature-256 con una
//    o dos firmas separadas por coma (rotación de clave). Firma = hex(HMAC-SHA256(secreto,
//    "<timestamp>.<cuerpo crudo>")). Se rechaza si el reloj difiere más de 5 minutos.
// 2) Encabezado propio x-fhos-webhook-secret configurado en el webhook (campo headers de Channex).
// Siempre sobre el cuerpo crudo, antes de parsear el JSON.
import { createHmac, timingSafeEqual } from "node:crypto";

export const MAX_SKEW_SECONDS = 300;
export const SECRET_HEADER = "x-fhos-webhook-secret";

function sameHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb);
}

function sameText(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function signChannex(
  secret: string,
  timestamp: string,
  rawBody: string,
): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(rawBody)
    .digest("hex");
}

export type SignatureCheck =
  | { ok: true; method: "hmac" | "header" }
  | {
      ok: false;
      reason: "sin_secreto" | "sin_firma" | "reloj" | "firma_invalida";
    };

export function verifyChannexRequest(input: {
  secret: string;
  rawBody: string;
  headers: Headers;
  nowSeconds?: number;
}): SignatureCheck {
  if (!input.secret) return { ok: false, reason: "sin_secreto" };
  const ts = input.headers.get("x-hmac-timestamp");
  const sigs = input.headers.get("x-hmac-signature-256");
  if (ts && sigs) {
    const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (!/^\d+$/.test(ts) || Math.abs(now - Number(ts)) > MAX_SKEW_SECONDS)
      return { ok: false, reason: "reloj" };
    const expected = signChannex(input.secret, ts, input.rawBody);
    return sigs
      .split(",")
      .some((s) => sameHex(s.trim().toLowerCase(), expected))
      ? { ok: true, method: "hmac" }
      : { ok: false, reason: "firma_invalida" };
  }
  const header = input.headers.get(SECRET_HEADER);
  if (header)
    return sameText(header, input.secret)
      ? { ok: true, method: "header" }
      : { ok: false, reason: "firma_invalida" };
  return { ok: false, reason: "sin_firma" };
}
