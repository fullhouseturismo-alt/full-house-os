// Cliente de Supabase para componentes de servidor y acciones, con la sesión del usuario.
// Así la seguridad por fila (RLS) decide qué puede ver cada uno.
// Las lecturas son estrictas: si fallan, cortan (ver strict-reads.ts).
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "@/lib/env";
import type { Database } from "./database.types";
import { createServiceClient } from "./service";
import { strictReads } from "./strict-reads";

/**
 * Solo en desarrollo: la cookie "probar-falla" dice qué lecturas tienen que fallar, para probar el
 * aviso. "*" son todas menos la sesión y los alojamientos. En la app publicada no hace nada.
 */
async function testFailures(): Promise<(source: string) => boolean> {
  if (process.env.NODE_ENV !== "development") return () => false;
  const list = (await cookies()).get("probar-falla")?.value.split(".") ?? [];
  return (source) =>
    list.includes(source) ||
    (list.includes("*") &&
      !["memberships", "properties", "can_read"].includes(source));
}

/** Lecturas con la clave secreta para una pantalla que ya revisó el permiso. También son estrictas. */
export async function createServiceReader() {
  return strictReads(createServiceClient(), await testFailures());
}

export async function createClient() {
  const cookieStore = await cookies();
  const client = createServerClient<Database>(
    publicEnv.NEXT_PUBLIC_SUPABASE_URL,
    publicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, options);
            }
          } catch {
            // Desde un componente de servidor no se pueden escribir cookies:
            // el proxy ya renueva la sesión en cada pedido.
          }
        },
      },
    },
  );
  return strictReads(client, await testFailures());
}
