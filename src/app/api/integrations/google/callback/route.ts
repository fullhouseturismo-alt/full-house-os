// Vuelta de Google: comprueba el `state`, cambia el código por el permiso permanente y lo guarda en
// Vault, en la organización de Full House. El permiso nunca pasa por el navegador.
import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import {
  exchangeGoogleCode,
  GoogleAuthError,
  googleClient,
} from "@/integrations/google-ads/oauth";
import { getPanelContext } from "@/lib/auth";
import { createServiceReader } from "@/lib/supabase/server";
import { GOOGLE_STATE_COOKIE } from "../state";

export async function GET(request: NextRequest) {
  const back = (estado: string) => {
    const res = NextResponse.redirect(
      new URL(`/integraciones?google=${estado}`, request.nextUrl.origin),
    );
    res.cookies.set(GOOGLE_STATE_COOKIE, "", {
      path: "/api/integrations/google",
      maxAge: 0,
    });
    return res;
  };
  const ctx = await getPanelContext();
  if (!ctx.isAgencyAdmin) return back("sin-permiso");
  const q = request.nextUrl.searchParams;
  const state = request.cookies.get(GOOGLE_STATE_COOKIE)?.value;
  if (!state || q.get("state") !== state) return back("vencido");
  const code = q.get("code");
  if (!code) return back("cancelado");
  const client = googleClient();
  if (!client) return back("falta-cliente");
  try {
    const refresh = await exchangeGoogleCode(
      code,
      new URL("/api/integrations/google/callback", request.nextUrl.origin).href,
      client,
    );
    const db = await createServiceReader();
    const { data: org } = await db
      .from("organizations")
      .select("id")
      .eq("slug", "full-house")
      .single();
    const { data: secretId, error } = await db.rpc("store_secret", {
      p_secret: refresh,
      p_name: "google_ads:full-house",
      p_description: "Permiso de Google de la cuenta administradora",
    });
    if (error || !secretId || !org)
      throw new Error("No se pudo guardar el permiso");
    const { error: e } = await db.from("integrations").upsert(
      {
        org_id: org.id,
        property_id: null,
        provider: "google_ads",
        secret_id: secretId,
        status: "active",
        last_error: null,
        last_check_at: new Date().toISOString(),
      },
      { onConflict: "org_id,property_id,provider" },
    );
    if (e) throw new Error(`No se pudo guardar la conexión: ${e.message}`);
    return back("ok");
  } catch (err) {
    if (err instanceof GoogleAuthError) return back("permisos");
    Sentry.captureException(err);
    return back("error");
  }
}
