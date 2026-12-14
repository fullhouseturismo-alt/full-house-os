// Baja un calendario iCal que cargó el hotel (Airbnb, Booking, Vrbo, otro PMS). Son direcciones
// que escribe una persona, así que se aplican los mismos cuidados que el importador de la web:
// solo http y https en puertos comunes, sin usuario ni clave, sin direcciones internas (cada salto
// de redirección se vuelve a revisar), corte a los 15 segundos y a los 5 MB.
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  isPrivateAddress,
  parsePublicUrl,
  type LookupFn,
} from "@/integrations/web/fetch-page";
import type { IcalFetchResult } from "./types";

export const ICAL_FETCH_LIMITS = {
  maxBytes: 5_000_000,
  timeoutMs: 15_000,
  maxRedirects: 4,
};

export type IcalFetchDeps = {
  lookup?: LookupFn;
  fetchImpl?: typeof fetch;
};

const defaultLookup: LookupFn = (host) => dnsLookup(host, { all: true });

/** Valida la dirección de un calendario antes de guardarla (sin bajarla). */
export function validIcalUrl(raw: string): string | null {
  // webcal:// es http con otro nombre: lo usan Google Calendar y algunos PMS.
  const fixed = raw.trim().replace(/^webcals?:\/\//i, "https://");
  const url = parsePublicUrl(fixed);
  return url ? url.toString() : null;
}

async function hostIsPublic(
  host: string,
  lookup: LookupFn,
): Promise<boolean | "dns_failed"> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (isIP(bare)) return !isPrivateAddress(bare);
  try {
    const addrs = await lookup(bare);
    if (!addrs.length) return "dns_failed";
    return addrs.every((a) => !isPrivateAddress(a.address));
  } catch {
    return "dns_failed";
  }
}

async function readLimited(
  res: Response,
  maxBytes: number,
): Promise<string | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
}

export async function fetchIcal(
  rawUrl: string,
  deps: IcalFetchDeps = {},
): Promise<IcalFetchResult> {
  const lookup = deps.lookup ?? defaultLookup;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const firstRaw = validIcalUrl(rawUrl);
  const first = firstRaw ? parsePublicUrl(firstRaw) : null;
  if (!first) return { ok: false, reason: "invalid_url" };

  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    ICAL_FETCH_LIMITS.timeoutMs,
  );
  try {
    let url = first;
    for (let hop = 0; hop <= ICAL_FETCH_LIMITS.maxRedirects; hop++) {
      const pub = await hostIsPublic(url.hostname, lookup);
      if (pub === "dns_failed") return { ok: false, reason: "dns_failed" };
      if (!pub) return { ok: false, reason: "blocked_host" };
      const res = await fetchImpl(url.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent": "FullHouseOS-Calendario/1.0",
          accept: "text/calendar, text/plain;q=0.9, */*;q=0.5",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        const next = location
          ? parsePublicUrl(new URL(location, url).toString())
          : null;
        if (!next) return { ok: false, reason: "bad_redirect" };
        url = next;
        continue;
      }
      if (!res.ok)
        return { ok: false, reason: "http_error", detail: String(res.status) };
      const text = await readLimited(res, ICAL_FETCH_LIMITS.maxBytes);
      if (text === null) return { ok: false, reason: "too_large" };
      return { ok: true, text, url: url.toString() };
    }
    return { ok: false, reason: "bad_redirect" };
  } catch (err) {
    if (controller.signal.aborted) return { ok: false, reason: "timeout" };
    return {
      ok: false,
      reason: "http_error",
      detail: err instanceof Error ? err.message.slice(0, 120) : undefined,
    };
  } finally {
    clearTimeout(timer);
  }
}
