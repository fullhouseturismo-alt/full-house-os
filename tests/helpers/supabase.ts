// Ayudas para tests contra fhos-dev: cliente con clave secreta para preparar datos
// y usuarios de prueba que se crean y se borran en cada corrida.
import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

export type Db = SupabaseClient<Database>;

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Falta ${name} (los tests leen .env.local)`);
  return v;
}

export function adminClient(): Db {
  return createClient<Database>(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function anonClient(): Db {
  return createClient<Database>(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"),
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

export const runId = () => randomBytes(4).toString("hex");

export type TestUser = { id: string; email: string; password: string; client: Db };

/** Crea un usuario de prueba (dominio .test) y devuelve un cliente con su sesión. */
export async function createTestUser(admin: Db, label: string): Promise<TestUser> {
  const email = `qa-${label}-${runId()}@fullhouse.test`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) throw error ?? new Error("No se creó el usuario");
  const client = anonClient();
  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw signInError;
  return { id: data.user.id, email, password, client };
}

export async function deleteTestUsers(admin: Db, users: (TestUser | undefined)[]) {
  for (const u of users) {
    if (u) await admin.auth.admin.deleteUser(u.id);
  }
}

/** Cliente normal en el que una lectura (tabla o función) responde con error, como si la base fallara. */
export function failingClient(source: string): Db {
  return createClient<Database>(env("NEXT_PUBLIC_SUPABASE_URL"), env("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const path = new URL(String(input instanceof Request ? input.url : input)).pathname;
        const read = path.includes("/rpc/") || ["GET", "HEAD"].includes(init?.method ?? "GET");
        return read && path.endsWith(`/${source}`)
          ? Response.json({ code: "57014", message: "falla de prueba" }, { status: 500 })
          : fetch(input, init);
      },
    },
  });
}
