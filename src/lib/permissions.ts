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
