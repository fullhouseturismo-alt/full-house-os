// Equipo de un hotel: quién puede sumar gente y con qué rol. Los roles de Full House no se dan acá.
import "server-only";
import type { PanelContext } from "@/lib/auth";
import type { Database } from "@/lib/supabase/database.types";

type Role = Database["public"]["Enums"]["member_role"];

export const TEAM_ROLES = [
  "owner",
  "manager",
  "reception",
  "sales",
  "housekeeping",
  "maintenance",
] as const satisfies readonly Role[];
export type TeamRole = (typeof TEAM_ROLES)[number];

export const ROLE_HELP: Record<TeamRole, string> = {
  owner: "Ve y cambia todo, también los números y el equipo.",
  manager: "Lo mismo que el dueño, menos el equipo.",
  reception: "Reservas, recepción, caja y conversaciones. No ve los números.",
  sales: "Conversaciones, reservas y campañas. No ve la caja.",
  housekeeping: "Solo su lista de limpieza.",
  maintenance: "Solo su lista de arreglos.",
};

/** Dueño de esa empresa o Full House. */
export function canManageTeam(ctx: PanelContext, orgId: string): boolean {
  return (
    ctx.isAgencyAdmin ||
    ctx.roles.some(
      (r) => r.orgId === orgId && r.role === "owner" && !r.propertyId,
    )
  );
}
