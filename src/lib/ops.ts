// Permiso para limpieza y mantenimiento. Limpieza no ve reservas ni huéspedes (RLS), así que el
// tablero se arma en el servidor y le llega solo qué unidad, qué tarea y a qué hora llega alguien.
import "server-only";
import { getPanelContext, type PanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

const CLEAN = new Set(["owner", "manager", "reception", "housekeeping"]);
const DESK = new Set(["owner", "manager", "reception"]);
const FIX = new Set(["owner", "manager", "reception", "maintenance"]);

export async function getOps(propertyId: string) {
  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data: p } = await supabase
    .from("properties")
    .select("id, org_id, name, timezone")
    .eq("id", propertyId)
    .maybeSingle();
  if (!p) return null;
  const roles = ctx.roles
    .filter(
      (r) => r.orgId === p.org_id && (!r.propertyId || r.propertyId === p.id),
    )
    .map((r) => r.role);
  const clean = ctx.isAgencyAdmin || roles.some((r) => CLEAN.has(r));
  const fix = ctx.isAgencyAdmin || roles.some((r) => FIX.has(r));
  const desk = ctx.isAgencyAdmin || roles.some((r) => DESK.has(r));
  if (!clean && !fix) return null;
  return {
    userId: ctx.user.id,
    orgId: p.org_id,
    propertyId: p.id,
    timezone: p.timezone,
    today: toLocalDateString(new Date(), p.timezone),
    clean,
    fix,
    /** Ve también los pedidos que resuelve recepción (ofertas, disconformes). */
    desk,
  };
}

/** Solo limpieza o mantenimiento en todos lados: el panel les muestra nada más que Operaciones. */
export function onlyOps(ctx: PanelContext): boolean {
  return (
    ctx.roles.length > 0 &&
    ctx.roles.every(
      (r) => r.role === "housekeeping" || r.role === "maintenance",
    )
  );
}
