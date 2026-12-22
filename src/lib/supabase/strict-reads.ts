// Lecturas que no mienten: si la base responde con error, se registra en Sentry y se corta, para que
// la pantalla muestre el aviso con "Reintentar" y nunca una lista vacía.
// Las escrituras (insert, update, delete y funciones que guardan) siguen devolviendo { error }.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { after } from "next/server";
import type { Database } from "./database.types";

/** Funciones de la base que solo leen. Las demás las revisa quien las llama. */
export const READ_FUNCTIONS = new Set([
  "ad_leads",
  "ad_spend",
  "audience_guests",
  "availability",
  "can_read",
  "can_view_guest_docs",
  "cash_session_expected",
  "click_id_coverage",
  "contact_panel",
  "conversion_health",
  "email_block_reason",
  "email_campaign_stats",
  "email_usage",
  "inventory_free",
  "occupancy_by_day",
  "offer_learning",
  "offer_priors",
  "offer_units_taken",
  "rate_facts",
  "response_times",
  "revenue_outlook",
  "revenue_panel",
  "satisfaction_map",
  "segment_guests",
  "segment_summary",
  "unit_is_free",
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
  // En Vercel la función se puede apagar al responder: se espera a que el aviso salga.
  try {
    after(() => Sentry.flush(2000));
  } catch {
    // Fuera de un pedido (tareas en segundo plano) lo espera src/trigger/init.ts.
  }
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
 * Devuelve el mismo cliente con las lecturas estrictas, sin tocar el original. Lo que calcula precios
 * o disponibilidad lo usa siempre, venga de donde venga el cliente. `fails` es solo para las pruebas: dice qué lecturas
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
  return Object.assign(Object.create(client) as typeof client, {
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
