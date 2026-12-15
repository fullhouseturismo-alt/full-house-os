// Caja por turno: se abre con un monto, junta cobros y retiros, y cierra con arqueo (contar la plata
// y compararla con lo registrado). La diferencia queda guardada con su motivo.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { deskResult, type DeskResult } from "./errors";

type Db = SupabaseClient<Database>;

export const MOVEMENT_KIND: Record<string, string> = {
  payment_in: "Cobro",
  refund_out: "Devolución",
  withdrawal: "Retiro",
  deposit: "Ingreso",
  expense: "Gasto",
};

/** {"ARS:cash": 1500} → filas ordenadas, el efectivo primero. */
export function cashRows(totals: unknown): { key: string; currency: "ARS" | "USD"; method: string; cents: number }[] {
  const obj = totals && typeof totals === "object" ? (totals as Record<string, unknown>) : {};
  return Object.entries(obj)
    .map(([key, v]) => {
      const [currency, method] = key.split(":");
      return { key, currency: currency === "USD" ? ("USD" as const) : ("ARS" as const), method: method ?? "other", cents: Number(v) };
    })
    .sort((a, b) => Number(b.method === "cash") - Number(a.method === "cash") || a.key.localeCompare(b.key));
}

export async function openCash(db: Db, propertyId: string, openingCents: number, userId: string): Promise<DeskResult<string>> {
  const { data, error } = await db.rpc("open_cash_session", {
    p_property_id: propertyId,
    p_opening_cents: openingCents,
    p_user: userId,
  });
  return deskResult(data, error);
}

export async function addCashMovement(
  db: Db,
  m: { sessionId: string; kind: "withdrawal" | "deposit" | "expense"; amountCents: number; description: string; ref: string; userId: string },
): Promise<DeskResult<string>> {
  const { data, error } = await db.rpc("add_cash_movement", {
    p_session_id: m.sessionId,
    p_kind: m.kind,
    p_amount_cents: m.amountCents,
    p_description: m.description,
    p_ref: m.ref,
    p_user: m.userId,
  });
  return deskResult(data, error);
}

export async function closeCash(
  db: Db,
  c: { sessionId: string; counted: Record<string, number>; notes: string; userId: string },
): Promise<DeskResult<number>> {
  const { data, error } = await db.rpc("close_cash_session", {
    p_session_id: c.sessionId,
    p_counted: c.counted,
    p_notes: c.notes || undefined,
    p_user: c.userId,
  });
  const r = deskResult(data, error);
  if (r.ok) {
    const { data: s } = await db.from("cash_sessions").select("org_id, property_id").eq("id", c.sessionId).single();
    if (s)
      await track(db, {
        orgId: s.org_id,
        propertyId: s.property_id,
        name: "cash_session_closed",
        dedupKey: `cash_session_closed:${c.sessionId}`,
        source: "panel",
        properties: { cash_session_id: c.sessionId, difference_cents: r.value },
      });
  }
  return r;
}
