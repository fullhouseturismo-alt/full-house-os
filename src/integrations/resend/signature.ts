// Autenticidad de los avisos de Resend (los firma Svix): svix-signature trae una o más firmas
// "v1,<base64>" de HMAC-SHA256 sobre "<svix-id>.<svix-timestamp>.<cuerpo crudo>". La clave es lo que
// sigue a "whsec_", en base64. Se rechaza si el reloj difiere más de 5 minutos.
import { createHmac, timingSafeEqual } from "node:crypto";

export const MAX_SKEW_SECONDS = 300;

export function signResend(
  secret: string,
  id: string,
  timestamp: string,
  rawBody: string,
): string {
  return createHmac(
    "sha256",
    Buffer.from(secret.replace(/^whsec_/, ""), "base64"),
  )
    .update(`${id}.${timestamp}.${rawBody}`)
    .digest("base64");
}

export function verifyResend(i: {
  secret: string;
  rawBody: string;
  headers: Headers;
  nowSeconds?: number;
}): boolean {
  const id = i.headers.get("svix-id");
  const ts = i.headers.get("svix-timestamp");
  const sigs = i.headers.get("svix-signature");
  if (!i.secret || !id || !ts || !sigs || !/^\d+$/.test(ts)) return false;
  const now = i.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(ts)) > MAX_SKEW_SECONDS) return false;
  const expected = Buffer.from(signResend(i.secret, id, ts, i.rawBody));
  return sigs.split(" ").some((s) => {
    const [version, value] = s.split(",");
    const got = Buffer.from(value ?? "");
    return (
      version === "v1" &&
      got.length === expected.length &&
      timingSafeEqual(got, expected)
    );
  });
}
