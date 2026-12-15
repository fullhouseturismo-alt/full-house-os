// Cuenta del huésped: cargos, consumos, ajustes con motivo, cobros, devoluciones y división. Todo
// pasa por funciones de la base que hacen todo o nada. `ref` es una clave única por intento: si el
// botón se toca dos veces, se cobra una sola.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { deskResult, type DeskResult } from "./errors";

type Db = SupabaseClient<Database>;

export const PAYMENT_METHODS = {
  cash: "Efectivo",
  transfer: "Transferencia",
  debit: "Débito",
  credit: "Crédito",
  mercadopago: "Mercado Pago",
  other: "Otro",
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
export const METHOD_KEYS = Object.keys(PAYMENT_METHODS) as [PaymentMethod, ...PaymentMethod[]];

export const ITEM_KIND: Record<string, string> = {
  room_night: "Alojamiento",
  extra: "Extra",
  order: "Pedido",
  consumption: "Consumo",
  tax: "Impuesto",
  adjustment: "Ajuste",
  payment: "Pago",
  refund: "Devolución",
};

export type Charge = {
  reservationId: string;
  kind: "consumption" | "extra" | "adjustment";
  description: string;
  quantity: number;
  unitPriceCents: number;
  ref: string;
  folioId?: string | null;
  reason?: string | null;
  date?: string | null;
  userId?: string | null;
};

export async function addCharge(db: Db, c: Charge): Promise<DeskResult<string>> {
  const { data, error } = await db.rpc("folio_charge", {
    p_reservation_id: c.reservationId,
    p_kind: c.kind,
    p_description: c.description,
    p_quantity: c.quantity,
    p_unit_price_cents: c.unitPriceCents,
    p_ref: c.ref,
    p_folio_id: c.folioId ?? undefined,
    p_reason: c.reason ?? undefined,
    p_user: c.userId ?? undefined,
    p_date: c.date ?? undefined,
  });
  const r = deskResult(data, error);
  if (r.ok) {
    const { data: res } = await db
      .from("reservations")
      .select("org_id, property_id, guest_id, currency")
      .eq("id", c.reservationId)
      .single();
    if (res)
      await track(db, {
        orgId: res.org_id,
        propertyId: res.property_id,
        guestId: res.guest_id,
        name: "folio_charge",
        dedupKey: `folio_charge:${r.value}`,
        source: "panel",
        valueCents: Math.round(c.quantity * c.unitPriceCents),
        currency: res.currency === "USD" ? "USD" : "ARS",
        properties: { reservation_id: c.reservationId, kind: c.kind },
      });
  }
  return r;
}

export type Payment = {
  reservationId: string;
  method: PaymentMethod;
  amountCents: number;
  ref: string;
  refund?: boolean;
  folioId?: string | null;
  detail?: string | null;
  userId?: string | null;
};

export async function registerPayment(db: Db, p: Payment): Promise<DeskResult<string>> {
  const { data, error } = await db.rpc("folio_payment", {
    p_reservation_id: p.reservationId,
    p_method: p.method,
    p_amount_cents: p.amountCents,
    p_ref: p.ref,
    p_refund: p.refund ?? false,
    p_folio_id: p.folioId ?? undefined,
    p_detail: p.detail ?? undefined,
    p_user: p.userId ?? undefined,
  });
  return deskResult(data, error);
}

export async function splitFolio(
  db: Db,
  s: { reservationId: string; label: string; ref: string; itemIds: string[]; amountCents: number | null; userId?: string | null },
): Promise<DeskResult<string>> {
  const { data, error } = await db.rpc("split_folio", {
    p_reservation_id: s.reservationId,
    p_label: s.label,
    p_ref: s.ref,
    p_item_ids: s.itemIds,
    p_amount_cents: s.amountCents ?? undefined,
    p_user: s.userId ?? undefined,
  });
  return deskResult(data, error);
}
