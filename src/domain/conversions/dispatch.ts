// Despacha las conversiones pendientes del outbox: toma un lote, se lo pasa al adaptador de cada
// plataforma y guarda la respuesta. Si falla por algo pasajero reintenta con espera que se duplica
// (1, 2, 4... minutos) hasta 8 intentos; si la plataforma la rechaza, o se acaban, queda `dead` y avisa.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { loadConversionContext, type ConversionContext } from "./context";
import { ConversionPayload } from "./enqueue";
import { CONVERSION_KINDS, platformOf, type Platform } from "./mapping";

type Db = SupabaseClient<Database>;
export type OutboxRow = Database["public"]["Tables"]["outbox"]["Row"];

export const MAX_ATTEMPTS = 8;

export type SendOutcome =
  | { status: "sent"; simulated: boolean; response: Json }
  /** No hay con qué mandarla. `reason` se muestra en el panel. */
  | { status: "skipped"; reason: string }
  | { status: "rejected"; retryable: boolean; error: string; response?: Json };

export type SendRequest = {
  row: OutboxRow;
  propertyId: string;
  payload: ConversionPayload;
  context: ConversionContext;
  now: Date;
};
export type ConversionPorts = Record<
  Platform,
  (r: SendRequest) => Promise<SendOutcome>
>;

export type DispatchTotals = {
  taken: number;
  sent: number;
  skipped: number;
  retry: number;
  dead: number;
};

export type DeadConversion = {
  id: string;
  orgId: string;
  propertyId: string;
  platform: Platform;
  error: string;
};

/** Minutos hasta el próximo intento: 1, 2, 4, 8... */
export const backoffMinutes = (attempts: number) =>
  2 ** Math.max(0, attempts - 1);

async function sendOne(
  db: Db,
  ports: ConversionPorts,
  row: OutboxRow,
  now: Date,
): Promise<SendOutcome> {
  const platform = platformOf(row.kind);
  const payload = ConversionPayload.safeParse(row.payload);
  if (!platform || !payload.success || !row.property_id)
    return { status: "rejected", retryable: false, error: "Datos incompletos" };
  try {
    return await ports[platform]({
      row,
      propertyId: row.property_id,
      payload: payload.data,
      context: await loadConversionContext(db, row.org_id, payload.data),
      now,
    });
  } catch (err) {
    return {
      status: "rejected",
      retryable: true,
      error: err instanceof Error ? err.message : "Error desconocido",
    };
  }
}

export async function dispatchConversions(
  db: Db,
  ports: ConversionPorts,
  opts: {
    propertyId?: string;
    limit?: number;
    now?: Date;
    /** Aviso cuando una conversión queda sin salir. */
    onDead?: (d: DeadConversion) => void;
  } = {},
): Promise<DispatchTotals> {
  const now = opts.now ?? new Date();
  const totals: DispatchTotals = {
    taken: 0,
    sent: 0,
    skipped: 0,
    retry: 0,
    dead: 0,
  };
  const { data: rows, error } = await db.rpc("claim_conversions", {
    p_limit: opts.limit ?? 50,
    p_property_id: opts.propertyId,
    p_now: now.toISOString(),
  });
  if (error) throw new Error(`conversiones: ${error.message}`);
  totals.taken = rows.length;

  // De a 5 a la vez: alcanza para un lote por minuto sin saturar a nadie.
  const queue = [...rows];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      const r = await sendOne(db, ports, row, now);
      let patch: Database["public"]["Tables"]["outbox"]["Update"];
      if (r.status === "sent") {
        totals.sent++;
        patch = {
          status: "sent",
          simulated: r.simulated,
          response: r.response,
          sent_at: now.toISOString(),
          last_error: null,
        };
      } else if (r.status === "skipped") {
        totals.skipped++;
        patch = { status: "skipped", last_error: r.reason, response: null };
      } else {
        const dead = !r.retryable || row.attempts >= MAX_ATTEMPTS;
        totals[dead ? "dead" : "retry"]++;
        patch = {
          status: dead ? "dead" : "failed",
          last_error: r.error.slice(0, 500),
          response: r.response ?? null,
          next_attempt_at: new Date(
            now.getTime() + backoffMinutes(row.attempts) * 60_000,
          ).toISOString(),
        };
        if (dead)
          opts.onDead?.({
            id: row.id,
            orgId: row.org_id,
            propertyId: row.property_id!,
            platform: platformOf(row.kind)!,
            error: r.error,
          });
      }
      const { error: e } = await db
        .from("outbox")
        .update(patch)
        .eq("id", row.id);
      if (e) throw new Error(`conversiones ${row.id}: ${e.message}`);
    }
  };
  await Promise.all(Array.from({ length: 5 }, worker));
  return totals;
}

/** Vuelve a poner en la cola una que no salió. Las que ya salieron no se pueden repetir. */
export async function requeueConversion(
  db: Db,
  propertyId: string,
  id: string,
): Promise<boolean> {
  const { data, error } = await db
    .from("outbox")
    .update({
      status: "pending",
      attempts: 0,
      next_attempt_at: new Date().toISOString(),
      last_error: null,
    })
    .eq("id", id)
    .eq("property_id", propertyId)
    .in("status", ["dead", "skipped"])
    .in("kind", [...CONVERSION_KINDS])
    .select("id");
  if (error) throw new Error(`reenviar: ${error.message}`);
  return data.length === 1;
}
