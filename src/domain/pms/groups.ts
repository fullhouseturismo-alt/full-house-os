// Reservas de grupo: varias unidades para la misma gente. Se crea el grupo y después cada reserva
// en orden, todas con el mismo group_id y pasando por el candado. Si alguna no entra, las demás
// quedan hechas y se informa cuáles fallaron y por qué.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  createReservation,
  type Actor,
  type InventoryError,
  type NewReservation,
} from "./inventory";

type Db = SupabaseClient<Database>;

export type GroupInput = {
  orgId: string;
  propertyId: string;
  name: string;
  contactGuestId: string | null;
  notes?: string | null;
  /** Una reserva por unidad, sin propertyId ni groupId (se completan acá). */
  items: Omit<NewReservation, "propertyId" | "groupId">[];
};

export type GroupOutcome = {
  groupId: string;
  created: { index: number; reservationId: string }[];
  failed: { index: number; error: InventoryError }[];
};

export async function createGroupReservations(
  db: Db,
  g: GroupInput,
  actor: Actor,
): Promise<GroupOutcome> {
  const { data: group, error } = await db
    .from("reservation_groups")
    .insert({
      org_id: g.orgId,
      property_id: g.propertyId,
      name: g.name.trim().slice(0, 120) || "Grupo",
      contact_guest_id: g.contactGuestId,
      notes: g.notes?.trim() || null,
    })
    .select("id")
    .single();
  if (error || !group) throw error ?? new Error("No se creó el grupo");

  const outcome: GroupOutcome = { groupId: group.id, created: [], failed: [] };
  // En orden y de a una: así el candado decide igual que si las cargara una persona.
  for (const [index, item] of g.items.entries()) {
    const r = await createReservation(
      db,
      { ...item, propertyId: g.propertyId, groupId: group.id },
      actor,
    );
    if (r.ok)
      outcome.created.push({ index, reservationId: r.value.reservationId });
    else outcome.failed.push({ index, error: r.error });
  }
  return outcome;
}
