// Quién puede hacer qué en el panel, además de lo que ya controla RLS. Se usa antes de
// acciones que escriben con la clave secreta (enviar mensajes, simular). El alojamiento es
// obligatorio: un permiso dado en un alojamiento no vale en los otros de la misma empresa.
import type { PanelContext } from "@/lib/auth";

/** El rol vale donde se dio: en toda la organización o en un alojamiento puntual. */
function hasRole(
  ctx: PanelContext,
  orgId: string,
  roles: Set<string>,
  propertyId?: string,
): boolean {
  return ctx.roles.some(
    (r) =>
      r.orgId === orgId &&
      roles.has(r.role) &&
      (!r.propertyId || !propertyId || r.propertyId === propertyId),
  );
}

const SALES_ROLES = new Set(["owner", "manager", "reception", "sales"]);

/** Puede responder conversaciones y mover el pipeline de ese cliente. */
export function canSell(
  ctx: PanelContext,
  orgId: string,
  propertyId: string,
): boolean {
  return ctx.isAgencyAdmin || hasRole(ctx, orgId, SALES_ROLES, propertyId);
}

const MANAGE_ROLES = new Set(["owner", "manager"]);

/** Puede cambiar la configuración del alojamiento (vendedor IA, políticas). */
export function canManage(
  ctx: PanelContext,
  orgId: string,
  propertyId: string,
): boolean {
  return ctx.isAgencyAdmin || hasRole(ctx, orgId, MANAGE_ROLES, propertyId);
}

const INVENTORY_ROLES = new Set([
  "owner",
  "manager",
  "reception",
  "maintenance",
]);

/** Puede bloquear unidades (mantenimiento, uso propio) desde el calendario. */
export function canBlockUnits(
  ctx: PanelContext,
  orgId: string,
  propertyId: string,
): boolean {
  return ctx.isAgencyAdmin || hasRole(ctx, orgId, INVENTORY_ROLES, propertyId);
}

const PAYMENT_ROLES = new Set(["owner", "manager", "reception"]);

/** Puede confirmar cobros que valida una persona (transferencias). */
export function canConfirmPayments(
  ctx: PanelContext,
  orgId: string,
  propertyId: string,
): boolean {
  return ctx.isAgencyAdmin || hasRole(ctx, orgId, PAYMENT_ROLES, propertyId);
}

/** Dueño o encargado en algún alojamiento de la empresa: para lo que es de toda la empresa, como la ficha. */
export function canManageOrg(ctx: PanelContext, orgId: string): boolean {
  return ctx.isAgencyAdmin || hasRole(ctx, orgId, MANAGE_ROLES);
}
