// Quién puede llamar a las APIs públicas que usa la web del hotel (/api/track, /api/webchat):
// la propia app (para /demo-web) y los dominios cargados en el alojamiento.
import type { NextRequest } from "next/server";

export function corsHeaders(origin: string | null, methods = "POST, OPTIONS"): Record<string, string> {
  return origin
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": methods,
        "Access-Control-Allow-Headers": "Content-Type",
        Vary: "Origin",
      }
    : {};
}

export function trackingDomains(settings: unknown): string[] {
  const s = (settings ?? {}) as { tracking_domains?: unknown };
  return Array.isArray(s.tracking_domains) ? s.tracking_domains.filter((d): d is string => typeof d === "string") : [];
}

export function originAllowed(origin: string | null, request: NextRequest, domains: string[]): boolean {
  if (!origin) return true; // sendBeacon desde la misma página puede no mandar Origin
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (host === request.nextUrl.hostname) return true;
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

export function clientIp(request: NextRequest): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}
