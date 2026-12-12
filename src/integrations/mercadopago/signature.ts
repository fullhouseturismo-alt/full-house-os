// Firma de los webhooks de Mercado Pago. El encabezado x-signature trae "ts=...,v1=..."; v1 es el
// HMAC SHA-256 (hex) con el secreto del webhook sobre el manifiesto
// "id:<data.id>;request-id:<x-request-id>;ts:<ts>;". Si falta un dato, ese par se omite.
// El data.id alfanumérico de Orders (ORD...) se firma en minúsculas.
import { createHmac, timingSafeEqual } from "node:crypto";

export function parseSignatureHeader(
  header: string | null | undefined,
): { ts: string; v1: string } | null {
  if (!header) return null;
  let ts = "";
  let v1 = "";
  for (const part of header.split(",")) {
    const [k, ...rest] = part.split("=");
    const key = k?.trim();
    const value = rest.join("=").trim();
    if (key === "ts") ts = value;
    else if (key === "v1") v1 = value;
  }
  return ts && v1 ? { ts, v1 } : null;
}

export function signatureManifest(
  dataId: string | null | undefined,
  requestId: string | null | undefined,
  ts: string,
): string {
  let m = "";
  if (dataId)
    m += `id:${/^[a-z0-9]+$/i.test(dataId) ? dataId.toLowerCase() : dataId};`;
  if (requestId) m += `request-id:${requestId};`;
  m += `ts:${ts};`;
  return m;
}

function hmac(secret: string, manifest: string): string {
  return createHmac("sha256", secret).update(manifest).digest("hex");
}

function sameHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb);
}

export function verifyMercadoPagoSignature(input: {
  xSignature: string | null | undefined;
  xRequestId: string | null | undefined;
  dataId: string | null | undefined;
  secret: string;
}): boolean {
  if (!input.secret) return false;
  const parsed = parseSignatureHeader(input.xSignature);
  if (!parsed || !/^[0-9a-f]+$/i.test(parsed.v1)) return false;
  const expected = hmac(
    input.secret,
    signatureManifest(input.dataId, input.xRequestId, parsed.ts),
  );
  return sameHex(expected, parsed.v1.toLowerCase());
}

/** Arma un x-signature válido (para tests y para simular notificaciones). */
export function signMercadoPago(input: {
  dataId: string;
  requestId: string;
  ts: string;
  secret: string;
}): string {
  const v1 = hmac(
    input.secret,
    signatureManifest(input.dataId, input.requestId, input.ts),
  );
  return `ts=${input.ts},v1=${v1}`;
}
