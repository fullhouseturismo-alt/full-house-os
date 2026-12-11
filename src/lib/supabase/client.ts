// Cliente de Supabase para el navegador.
// Flujo "implicit" en el login por link mágico: el link sirve aunque se abra en otro
// navegador o en la app de email del celular (con PKCE solo anda en el mismo navegador).
import { createBrowserClient } from "@supabase/ssr";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

export function createClient() {
  return createBrowserClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    { auth: { flowType: "implicit" } },
  );
}
