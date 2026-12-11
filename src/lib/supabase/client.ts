// Clientes de Supabase para el navegador.
import { createBrowserClient } from "@supabase/ssr";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";

/** Cliente con sesión en cookies (la comparte con el servidor). */
export function createClient() {
  return createBrowserClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  );
}

/**
 * Cliente solo para pedir el link mágico, con flujo "implicit": el link trae la sesión
 * y sirve aunque se abra en otro navegador o en la app de email del celular.
 * (El cliente con cookies usa PKCE, que solo anda en el mismo navegador donde se pidió.)
 */
export function createOtpClient() {
  return createPlainClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      auth: {
        flowType: "implicit",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}
