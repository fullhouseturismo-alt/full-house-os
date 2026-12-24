// Fecha guardada mientras se paga la seña (en la web o con el link del vendedor): 15 minutos a nombre de esa cotización. Pasa por
// el mismo candado que las reservas (hold_inventory en la base), cierra la fecha en los canales y deja
// anotado desde ya el pedido para reabrirla al vencer. Vencida no ocupa lugar, aunque nadie la borre.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { addDays } from "@/domain/booking/stay";
import type { Database, Json } from "@/lib/supabase/database.types";
import { enqueueAriPush } from "./inventory";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export const HOLD_MINUTES = 15;
/** Fechas guardadas a la vez desde una misma conexión, para que nadie cierre el hotel sin pagar. */
export const MAX_HOLDS_PER_IP = 4;
/** Margen para que, al avisar a los canales, la base ya la dé por vencida. */
const REOPEN_MARGIN_MS = 10_000;

export type HoldError =
  "sin_lugar" | "demasiados_intentos" | "cotizacion_invalida";
export type HoldResult =
  { ok: true; expiresAt: string } | { ok: false; error: HoldError };

const Held = z.object({
  block_id: z.uuid(),
  expires_at: z.string(),
  created: z.boolean(),
  released: z
    .object({ unit_type_id: z.uuid(), from: z.string(), to: z.string() })
    .nullish(),
});

/** Lo que se guarda, según la cotización. */
const Stay = z.object({
  unit_type_id: z.uuid(),
  check_in: z.string(),
  check_out: z.string(),
});

/** Guarda la fecha de una cotización web. `replaces`: la que esta misma persona tenía a medias. */
export async function holdForQuote(
  db: Db,
  quoteId: string,
  replaces?: string | null,
): Promise<HoldResult> {
  // Se lee antes: si fallara después, la fecha quedaría guardada sin avisar a los canales. Y el bloqueo
  // puede no estar más al instante, si la reserva entró justo.
  const { data: q } = await strictReads(db)
    .from("quotes")
    .select("org_id, property_id, items, created_by_type")
    .eq("id", quoteId)
    .maybeSingle();
  const stay = Stay.safeParse(q?.items);
  if (!q || !stay.success) return { ok: false, error: "cotizacion_invalida" };
  const s = stay.data;
  const { data, error } = await db.rpc("hold_inventory", {
    p_quote_id: quoteId,
    p_minutes: HOLD_MINUTES,
    p_replaces: replaces ?? undefined,
  });
  if (error) {
    const known = (
      ["sin_lugar", "demasiados_intentos", "cotizacion_invalida"] as const
    ).find((k) => error.message.includes(k));
    if (!known) throw new Error(`guardar la fecha: ${error.message}`);
    return { ok: false, error: known };
  }
  const held = Held.parse(data);
  if (!held.created) return { ok: true, expiresAt: held.expires_at };

  await db.from("audit_log").insert({
    org_id: q.org_id,
    action: "web_hold_created",
    entity: "inventory_block",
    entity_id: held.block_id,
    diff: {
      quote_id: quoteId,
      starts_on: s.check_in,
      ends_on: s.check_out,
      expires_at: held.expires_at,
      source: q.created_by_type,
    } as NonNullable<Json>,
  });
  const push = (typeId: string, from: string, to: string, notBefore?: Date) =>
    enqueueAriPush(
      db,
      q.org_id,
      q.property_id,
      [typeId],
      from,
      addDays(to, -1),
      {
        scope: "availability",
        notBefore,
      },
    );
  await push(s.unit_type_id, s.check_in, s.check_out);
  // Se manda la disponibilidad real de ese momento: si pagó, sigue cerrada; si no, se reabre.
  await push(
    s.unit_type_id,
    s.check_in,
    s.check_out,
    new Date(new Date(held.expires_at).getTime() + REOPEN_MARGIN_MS),
  );
  if (held.released)
    await push(
      held.released.unit_type_id,
      held.released.from,
      held.released.to,
    );
  return { ok: true, expiresAt: held.expires_at };
}

export type ActiveHold = {
  unitTypeId: string;
  startsOn: string;
  endsOn: string;
  expiresAt: string;
};

/** La fecha guardada y vigente de una cotización, o null. */
export async function activeHold(
  raw: Db,
  quoteId: string,
  now = new Date(),
): Promise<ActiveHold | null> {
  const db = strictReads(raw);
  const { data, error } = await db
    .from("inventory_blocks")
    .select("unit_type_id, starts_on, ends_on, expires_at")
    .eq("source", "web_hold")
    .eq("quote_id", quoteId)
    .gt("expires_at", now.toISOString())
    .maybeSingle();
  if (error) throw new Error(`fecha guardada: ${error.message}`);
  return data?.expires_at
    ? {
        unitTypeId: data.unit_type_id,
        startsOn: data.starts_on,
        endsOn: data.ends_on,
        expiresAt: data.expires_at,
      }
    : null;
}

/** true si desde esa conexión ya hay demasiadas fechas guardadas en el alojamiento. */
export async function tooManyHolds(
  raw: Db,
  propertyId: string,
  ip: string | null,
  exceptQuoteId?: string | null,
): Promise<boolean> {
  const db = strictReads(raw);
  if (!ip) return false;
  let q = db
    .from("inventory_blocks")
    .select("id, quotes!inner(attribution)", { count: "exact", head: true })
    .eq("property_id", propertyId)
    .eq("source", "web_hold")
    .eq("quotes.attribution->>ip", ip)
    .gt("expires_at", new Date().toISOString());
  if (exceptQuoteId) q = q.neq("quote_id", exceptQuoteId);
  const { count, error } = await q;
  if (error) throw new Error(`fechas guardadas: ${error.message}`);
  return (count ?? 0) >= MAX_HOLDS_PER_IP;
}
