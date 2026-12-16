// Lecturas que no mienten: si la base responde con error, se registra en Sentry y se corta, para que
// la pantalla muestre el aviso con "Reintentar" y nunca una lista vacía.
// Las escrituras (insert, update, delete y funciones que guardan) siguen devolviendo { error }.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

/** Funciones de la base que solo leen. Las demás las revisa quien las llama. */
export const READ_FUNCTIONS = new Set([
  "availability",
  "can_read",
  "can_view_guest_docs",
  "cash_session_expected",
  "response_times",
]);

/** Se pidió una página que ya no existe: no hay filas, no es una falla. */
const OUT_OF_RANGE = "PGRST103";

export class ReadError extends Error {
  constructor(
    readonly source: string,
    readonly code: string,
    /** La provocó una prueba: no se manda a Sentry, para no tapar las fallas reales. */
    readonly provoked = false,
  ) {
    super(`No se pudo leer ${source} (${code})`);
    this.name = "ReadError";
  }
}

/** Registra la falla en Sentry (sin datos de huéspedes: solo tabla y código) y corta. */
export function failRead(
  source: string,
  error: unknown,
  provoked = false,
): never {
  const code =
    error && typeof error === "object" && "code" in error && error.code
      ? String(error.code)
      : "sin código";
  const e = new ReadError(source, code, provoked);
  Sentry.captureException(e, {
    tags: { tipo: "lectura", tabla: source, codigo: code },
    fingerprint: ["lectura", source, code],
  });
  console.error(e.message);
  throw e;
}

/** Filtro de Sentry: descarta las fallas que provocó una prueba. */
export const isProvoked = (e: unknown) =>
  e instanceof Error && "provoked" in e && e.provoked === true;

type Reply = { error: unknown; status?: number };

/** `query` es una consulta de Supabase: se ejecuta al esperarla, y ahí se revisa. */
function guard<Q extends object>(
  query: Q,
  source: string,
  provoked: boolean,
): Q {
  const q = query as Q & PromiseLike<Reply>;
  const run = q.then.bind(q) as PromiseLike<Reply>["then"];
  q.then = ((ok, ko) =>
    run((r) => {
      const code = (r.error as { code?: string } | null)?.code;
      // Un conteo que falla con 404 llega sin error y con estado 204.
      if ((r.error && code !== OUT_OF_RANGE) || r.status === 204)
        failRead(source, r.error, provoked);
      return r;
    }).then(ok, ko)) as typeof q.then;
  return query;
}

/**
 * Hace estrictas las lecturas de un cliente. `fails` es solo para las pruebas: dice qué lecturas
 * tienen que fallar, y se le pide a la base algo que no existe.
 */
export function strictReads(
  client: SupabaseClient<Database>,
  fails: (source: string) => boolean = () => false,
): SupabaseClient<Database> {
  const missing = "prueba_de_falla";
  const from = client.from.bind(client) as (t: string) => {
    select: (...a: unknown[]) => object;
  };
  const rpc = client.rpc.bind(client) as (f: string, ...a: unknown[]) => object;
  return Object.assign(client, {
    from(table: string) {
      const q = from(table);
      const read = from(fails(table) ? missing : table);
      q.select = (...args) => guard(read.select(...args), table, fails(table));
      return q;
    },
    rpc(name: string, ...args: unknown[]) {
      if (!READ_FUNCTIONS.has(name)) return rpc(name, ...args);
      return guard(
        rpc(fails(name) ? missing : name, ...args),
        name,
        fails(name),
      );
    },
  });
}
