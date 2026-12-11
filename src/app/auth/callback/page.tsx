"use client";
// Vuelta del link mágico. Acepta las tres formas en que Supabase puede devolver la sesión:
// token en el fragmento (#access_token, flujo implicit), ?token_hash (plantilla propia) y ?code (PKCE).
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { createClient } from "@/lib/supabase/client";
import { finishLogin } from "../actions";

const LINK_VENCIDO = "El link venció o ya se usó. Pedí uno nuevo.";

export default function AuthCallbackPage() {
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    async function completar() {
      const supabase = createClient();
      const query = new URLSearchParams(window.location.search);
      const hash = new URLSearchParams(window.location.hash.slice(1));

      if (hash.get("error") || query.get("error")) {
        setError(LINK_VENCIDO);
        return;
      }

      const tokenHash = query.get("token_hash");
      const code = query.get("code");
      if (tokenHash) {
        const { error } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: "email",
        });
        if (error) return setError(LINK_VENCIDO);
      } else if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) return setError(LINK_VENCIDO);
      }

      // Con el flujo implicit, el cliente toma la sesión del fragmento al iniciarse.
      const { data } = await supabase.auth.getSession();
      if (!data.session) return setError(LINK_VENCIDO);

      const resultado = await finishLogin();
      if (resultado && !resultado.ok) setError(resultado.message);
    }

    completar().catch(() =>
      setError("Algo falló al entrar. Probá de nuevo en un rato."),
    );
  }, []);

  return (
    <main className="dark flex min-h-dvh flex-1 flex-col items-center justify-center bg-background px-6 text-foreground">
      <Logo className="text-3xl text-white" />
      {error ? (
        <div className="mt-8 max-w-sm text-center" role="alert">
          <p>{error}</p>
          <Link href="/login" className="mt-4 inline-block text-brand underline">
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
