// Huésped de una reserva cargada a mano o importada: si trae teléfono o email se busca la ficha
// existente con la resolución de identidad (sin duplicar); si solo trae nombre, se crea una ficha
// nueva con ese nombre.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { normalizeIdentifiers, resolveGuest } from "@/domain/identity/resolve";

type Db = SupabaseClient<Database>;

export type GuestInput = {
  name: string;
  phone?: string | null;
  email?: string | null;
  isDemo?: boolean;
};

/** Separa "Ana María Pérez" en nombre y apellido (el último término es el apellido). */
export function splitName(full: string): {
  firstName: string | null;
  lastName: string | null;
} {
  const parts = full.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: null, lastName: null };
  if (parts.length === 1) return { firstName: parts[0], lastName: null };
  return {
    firstName: parts.slice(0, -1).join(" "),
    lastName: parts[parts.length - 1],
  };
}

export async function findOrCreateGuest(
  db: Db,
  orgId: string,
  g: GuestInput,
): Promise<{ guestId: string; created: boolean }> {
  const name = g.name.trim().slice(0, 120);
  const { firstName, lastName } = splitName(name);
  const ids = { phone: g.phone ?? null, email: g.email ?? null };
  if (normalizeIdentifiers(ids).length > 0) {
    const r = await resolveGuest(db, orgId, ids, {
      firstName,
      lastName,
      displayName: name || null,
      isDemo: g.isDemo ?? false,
    });
    return { guestId: r.guestId, created: r.created };
  }
  const { data, error } = await db
    .from("guests")
    .insert({
      org_id: orgId,
      first_name: firstName,
      last_name: lastName,
      display_name: name || null,
      is_demo: g.isDemo ?? false,
    })
    .select("id")
    .single();
  if (error) throw error;
  return { guestId: data.id, created: true };
}
