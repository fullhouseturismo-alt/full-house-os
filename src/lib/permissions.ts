// Quién puede hacer qué en el panel, además de lo que ya controla RLS. Se usa antes de
// acciones que escriben con la clave secreta (enviar mensajes, simular).
import type { PanelContext } from "@/lib/auth";

const SALES_ROLES = new Set(["owner", "manager", "reception", "sales"]);

/** Puede responder conversaciones y mover el pipeline de ese cliente. */
export function canSell(ctx: PanelContext, orgId: string): boolean {
  return (
    ctx.isAgencyAdmin ||
    ctx.roles.some((r) => r.orgId === orgId && SALES_ROLES.has(r.role))
  );
}

const MANAGE_ROLES = new Set(["owner", "manager"]);

/** Puede cambiar la configuración del alojamiento (vendedor IA, políticas). */
export function canManage(ctx: PanelContext, orgId: string): boolean {
  return (
    ctx.isAgencyAdmin ||
    ctx.roles.some((r) => r.orgId === orgId && MANAGE_ROLES.has(r.role))
  );
}

const INVENTORY_ROLES = new Set([
  "owner",
  "manager",
  "reception",
  "maintenance",
]);

/** Puede bloquear unidades (mantenimiento, uso propio) desde el calendario. */
export function canBlockUnits(ctx: PanelContext, orgId: string): boolean {
  return (
    ctx.isAgencyAdmin ||
    ctx.roles.some((r) => r.orgId === orgId && INVENTORY_ROLES.has(r.role))
  );
}

const PAYMENT_ROLES = new Set(["owner", "manager", "reception"]);

/** Puede confirmar cobros que valida una persona (transferencias). */
export function canConfirmPayments(ctx: PanelContext, orgId: string): boolean {
  return (
    ctx.isAgencyAdmin ||
    ctx.roles.some((r) => r.orgId === orgId && PAYMENT_ROLES.has(r.role))
  );
}
