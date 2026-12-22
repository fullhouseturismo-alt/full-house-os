// Quién ve los números del negocio en un alojamiento: dueño, encargado y Full House con acceso completo.
// Recepción, ventas y Full House con acceso solo comercial no los ven (RLS lo corta igual).
import "server-only";
import {
  getPanelContext,
  type PanelContext,
  type PanelProperty,
} from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export async function canSeeFinance(
  ctx: PanelContext,
  p: Pick<PanelProperty, "id" | "orgId">,
): Promise<boolean> {
  if (!canManage(ctx, p.orgId, p.id)) return false;
  const { data } = await (
    await createClient()
  ).rpc("can_read", { target: p.orgId, area: "management" });
  return data === true;
}

/** Para las acciones: el alojamiento del formulario, solo si esta persona ve sus números. */
export async function openFinance(propertyId: unknown) {
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === propertyId);
  if (!p || !(await canSeeFinance(ctx, p))) return null;
  return { ctx, p, db: await createClient() };
}
