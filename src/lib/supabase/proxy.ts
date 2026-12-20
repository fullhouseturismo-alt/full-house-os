// Renueva la sesión de Supabase en cada pedido y protege el panel:
// sin sesión, toda ruta del panel redirige a /login.
import { hotelDomain } from "@/lib/hotel-domain";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { publicEnv } from "@/lib/env";

const PUBLIC_PREFIXES = [
  "/login",
  "/auth",
  "/g/",
  "/u/",
  "/r/",
  "/e/",
  "/api/",
  "/monitoring",
  "/demo-web",
];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(p));
}

export async function updateSession(request: NextRequest) {
  // reservas.hotel.com abre directo su web de reservas.
  const domain = hotelDomain(request.headers.get("host") ?? "");
  if (domain && request.nextUrl.pathname === "/") {
    const url = request.nextUrl.clone();
    url.pathname = `/r/dominio--${domain}`;
    return NextResponse.rewrite(url);
  }
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers ?? {})) {
            response.headers.set(key, value);
          }
        },
      },
    },
  );

  // getClaims valida el token; no meter código entre createServerClient y esta llamada.
  const { data } = await supabase.auth.getClaims();
  const signedIn = Boolean(data?.claims?.sub);

  if (!signedIn && !isPublicPath(request.nextUrl.pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}
