// Permiso de mostrador: quién puede mover plata, hacer check-in y ver fichas en un alojamiento.
// Se chequea con la sesión del usuario (RLS) antes de escribir con la clave secreta.
import "server-only";
import {
  receptionSettings,
  type ReceptionSettings,
} from "@/domain/pms/reception-settings";
import { getPanelContext, type PanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canConfirmPayments, canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const NO_DESK =
  "No tenés permiso para trabajar en la recepción de este alojamiento.";
export const NO_MANAGE = "Eso lo puede hacer solo el dueño o el encargado.";

export type FormResult =
  { ok: true; message?: string } | { ok: false; message: string };

export type Desk = {
  ctx: PanelContext;
  userId: string;
  orgId: string;
  propertyId: string;
  propertyName: string;
  currency: "ARS" | "USD";
  timezone: string;
  today: string;
  rawSettings: unknown;
  settings: ReceptionSettings;
  isDemo: boolean;
  /** Dueño, encargado o Full House con acceso completo. */
  manager: boolean;
};

export async function getDesk(propertyId: string): Promise<Desk | null> {
  const ctx = await getPanelContext();
  const supabase = await createClient();
  // Si el alojamiento no es suyo, RLS no devuelve nada.
  const { data: p } = await supabase
    .from("properties")
    .select("id, org_id, name, currency, timezone, settings, is_demo")
    .eq("id", propertyId)
    .maybeSingle();
  if (!p || !canConfirmPayments(ctx, p.org_id, p.id)) return null;
  // Full House con acceso solo comercial no toca la caja de ese cliente.
  const { data: finance } = await supabase.rpc("can_read", {
    target: p.org_id,
    area: "finance",
  });
  if (!finance) return null;
  return {
    ctx,
    userId: ctx.user.id,
    orgId: p.org_id,
    propertyId: p.id,
    propertyName: p.name,
    currency: p.currency === "USD" ? "USD" : "ARS",
    timezone: p.timezone,
    today: toLocalDateString(new Date(), p.timezone),
    rawSettings: p.settings,
    settings: receptionSettings(p.settings),
    isDemo: p.is_demo,
    manager: canManage(ctx, p.org_id, p.id),
  };
}

/** Permiso a partir de una reserva. */
export async function deskForReservation(
  reservationId: string,
): Promise<Desk | null> {
  if (!/^[0-9a-f-]{36}$/i.test(reservationId)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("reservations")
    .select("property_id")
    .eq("id", reservationId)
    .maybeSingle();
  return data ? getDesk(data.property_id) : null;
}
