// Nombres de los roles para mostrar en la interfaz.
import type { Database } from "@/lib/supabase/database.types";

type Role = Database["public"]["Enums"]["member_role"];

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Dueño",
  manager: "Encargado",
  reception: "Recepción",
  sales: "Ventas",
  housekeeping: "Limpieza",
  maintenance: "Mantenimiento",
  agency_admin: "Administrador Full House",
  agency_analyst: "Analista Full House",
  destination_viewer: "Municipio",
};
