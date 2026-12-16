// "Conectar con Google": manda a la pantalla de permisos de Google. Solo Full House.
// `state` viaja en una cookie para comprobar a la vuelta que el pedido salió de acá.
import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { googleAuthUrl, googleClient } from "@/integrations/google-ads/oauth";
import { getPanelContext } from "@/lib/auth";
import { GOOGLE_STATE_COOKIE } from "../state";

export async function GET(request: NextRequest) {
  const back = (estado: string) =>
    NextResponse.redirect(
      new URL(`/integraciones?google=${estado}`, request.nextUrl.origin),
    );
  const ctx = await getPanelContext();
  if (!ctx.isAgencyAdmin) return back("sin-permiso");
  const client = googleClient();
  if (!client) return back("falta-cliente");
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(
    googleAuthUrl(
      client,
      new URL("/api/integrations/google/callback", request.nextUrl.origin).href,
      state,
    ),
  );
  res.cookies.set(GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/api/integrations/google",
    maxAge: 600,
  });
  return res;
}
