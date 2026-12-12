// Descarga una página de la web del hotel para el importador de conocimiento y la deja en texto
// plano. Cuidados: solo http y https en los puertos de siempre, sin usuario ni clave en la URL,
// bloquea direcciones privadas, locales y de la nube (para que nadie use el importador para
// espiar la red interna), sigue como mucho 3 redirecciones y solo dentro del mismo sitio, corta
// a los 10 segundos y a los 2 MB.
import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";

export const FETCH_LIMITS = {
  maxBytes: 2_000_000,
  timeoutMs: 10_000,
  maxRedirects: 3,
  maxTextChars: 60_000,
};

export type FetchPageResult =
  | { ok: true; url: string; title: string | null; text: string }
  | {
      ok: false;
      reason:
        | "invalid_url"
        | "blocked_host"
        | "dns_failed"
        | "timeout"
        | "too_large"
        | "not_html"
        | "http_error"
        | "bad_redirect"
        | "empty";
      detail?: string;
    };

export type LookupFn = (
  host: string,
) => Promise<{ address: string; family: number }[]>;

export type FetchDeps = {
  lookup?: LookupFn;
  fetchImpl?: typeof fetch;
};

const defaultLookup: LookupFn = (host) => dnsLookup(host, { all: true });

function ipv4ToInt(ip: string): number {
  return (
    ip.split(".").reduce((acc, part) => (acc << 8) + Number(part), 0) >>> 0
  );
}

const V4_BLOCKED: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

/** true si la dirección no es pública (privada, local, reservada, multicast). */
export function isPrivateAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const n = ipv4ToInt(ip);
    return V4_BLOCKED.some(([base, bits]) => {
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    });
  }
  if (kind === 6) {
    const a = ip.toLowerCase().replace(/^\[|\]$/g, "");
    if (a === "::" || a === "::1") return true;
    // IPv4 dentro de IPv6 (::ffff:10.0.0.1 o ::ffff:a00:1).
    const mapped = a.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateAddress(mapped[1]!);
    const mappedHex = a.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1]!, 16);
      const lo = parseInt(mappedHex[2]!, 16);
      return isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
    }
    if (a.startsWith("::")) return true; // otras formas compatibles con IPv4, reservadas
    const first = parseInt(a.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 privadas
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 enlace local
    if ((first & 0xff00) === 0xff00) return true; // multicast
    if (a.startsWith("2001:db8")) return true; // documentación
    if (a.startsWith("64:ff9b")) return true; // traducción a IPv4
    return false;
  }
  return true;
}

/** Valida la forma de la URL (sin resolver el nombre). */
export function parsePublicUrl(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  const host = url.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".localhost")) return null;
  if (host.endsWith(".local") || host.endsWith(".internal")) return null;
  if (!isIP(host.replace(/^\[|\]$/g, "")) && !host.includes(".")) return null;
  url.hash = "";
  return url;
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

/** Mismo sitio: igual nombre, o uno es el otro con "www." adelante. */
function sameSite(a: string, b: string): boolean {
  const strip = (h: string) => h.toLowerCase().replace(/^www\./, "");
  return strip(a) === strip(b);
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  aacute: "á",
  eacute: "é",
  iacute: "í",
  oacute: "ó",
  uacute: "ú",
  ntilde: "ñ",
  Aacute: "Á",
  Eacute: "É",
  Iacute: "Í",
  Oacute: "Ó",
  Uacute: "Ú",
  Ntilde: "Ñ",
  uuml: "ü",
  iexcl: "¡",
  iquest: "¿",
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === "#") {
      const n =
        code[1]?.toLowerCase() === "x"
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000
        ? String.fromCodePoint(n)
        : m;
    }
    return ENTITIES[code] ?? m;
  });
}

/** Texto legible a partir del HTML: sin scripts, estilos ni etiquetas, con saltos de línea. */
export function htmlToText(html: string): {
  title: string | null;
  text: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? decodeEntities(titleMatch[1]!.replace(/\s+/g, " ").trim()) || null
    : null;
  const text = decodeEntities(
    html
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(
        /<(script|style|noscript|svg|template|iframe|head)[^>]*>[\s\S]*?<\/\1>/gi,
        " ",
      )
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(
        /<\/?(p|div|section|article|header|footer|li|ul|ol|tr|table|h[1-6]|nav|main|aside|blockquote)[^>]*>/gi,
        "\n",
      )
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, FETCH_LIMITS.maxTextChars);
  return { title, text };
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

export async function fetchPage(
  rawUrl: string,
  deps: FetchDeps = {},
): Promise<FetchPageResult> {
  const lookup = deps.lookup ?? defaultLookup;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const first = parsePublicUrl(rawUrl);
  if (!first) return { ok: false, reason: "invalid_url" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_LIMITS.timeoutMs);
  try {
    let url = first;
    for (let hop = 0; hop <= FETCH_LIMITS.maxRedirects; hop++) {
      const pub = await hostIsPublic(url.hostname, lookup);
      if (pub === "dns_failed") return { ok: false, reason: "dns_failed" };
      if (!pub) return { ok: false, reason: "blocked_host" };

      const res = await fetchImpl(url.toString(), {
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "user-agent": "FullHouseOS-Importador/1.0",
          accept: "text/html,text/plain;q=0.9",
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        const next = location
          ? parsePublicUrl(new URL(location, url).toString())
          : null;
        if (!next || !sameSite(next.hostname, first.hostname))
          return { ok: false, reason: "bad_redirect" };
        url = next;
        continue;
      }
      if (!res.ok)
        return { ok: false, reason: "http_error", detail: String(res.status) };
      const type = (res.headers.get("content-type") ?? "").toLowerCase();
      if (type && !type.includes("text/html") && !type.includes("text/plain"))
        return { ok: false, reason: "not_html", detail: type.slice(0, 60) };
      const body = await readLimited(res, FETCH_LIMITS.maxBytes);
      if (body === null) return { ok: false, reason: "too_large" };
      const parsed = type.includes("text/plain")
        ? { title: null, text: body.slice(0, FETCH_LIMITS.maxTextChars).trim() }
        : htmlToText(body);
      if (parsed.text.length < 20) return { ok: false, reason: "empty" };
      return { ok: true, url: url.toString(), ...parsed };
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
