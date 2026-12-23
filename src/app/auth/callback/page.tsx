"use client";
// Vuelta del link mágico. Acepta las tres formas en que Supabase puede devolver la sesión:
// tokens en el fragmento (#access_token, flujo implicit, el que usamos), ?token_hash
// (plantilla propia, cuando haya SMTP) y ?code (PKCE, mismo navegador).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { createClient } from "@/lib/supabase/client";
import { finishLogin } from "../actions";

const LINK_VENCIDO = "El link venció o ya se usó. Pedí uno nuevo.";

async function guardarSesion(): Promise<boolean> {
  const supabase = createClient();
  const query = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.slice(1));
  // Sacamos los tokens de la barra de direcciones apenas los leemos.
  window.history.replaceState(null, "", window.location.pathname);

  if (hash.get("error") || query.get("error")) return false;

  const accessToken = hash.get("access_token");
  const refreshToken = hash.get("refresh_token");
  const tokenHash = query.get("token_hash");
  const code = query.get("code");

  if (accessToken && refreshToken) {
    const { error } = await supabase.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });
    return !error;
  }
  if (tokenHash) {
    const { error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: "email",
    });
    return !error;
  }
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    return !error;
  }
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session);
}

export default function AuthCallbackPage() {
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    (async () => {
      if (!(await guardarSesion())) return setError(LINK_VENCIDO);
      const resultado = await finishLogin();
      if (!resultado.ok) return setError(resultado.message);
      // Carga completa a propósito: con redirect() desde la acción, tocar "Inicio" apenas
      // se entra dejaba la pantalla en blanco (Next 16.5.1).
      window.location.replace("/");
    })().catch(() =>
      setError("Algo falló al entrar. Probá de nuevo en un rato."),
    );
  }, []);

  return (
    <main className="dark flex min-h-dvh flex-1 flex-col items-center justify-center bg-background px-6 text-foreground">
      <Logo className="text-3xl text-white" />
      {error ? (
        <div className="mt-8 max-w-sm text-center" role="alert">
          <p>{error}</p>
          <Link
            href="/login"
            className="mt-4 inline-block text-brand underline"
          >
            Volver a entrar
          </Link>
        </div>
      ) : (
        <p className="mt-8 text-muted-foreground" role="status">
          Entrando...
        </p>
      )}
    </main>
  );
}
