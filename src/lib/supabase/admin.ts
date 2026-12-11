// Cliente con la clave secreta: saltea RLS. Solo para webhooks, tareas y el alta inicial
// del login, y siempre filtrando por org_id explícito. Nunca se importa desde el navegador.
import "server-only";
import { createClient } from "@supabase/supabase-js";
import { publicEnv, serverEnv } from "@/lib/env";
import type { Database } from "./database.types";

export function createAdminClient() {
  return createClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    serverEnv().SUPABASE_SECRET_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
