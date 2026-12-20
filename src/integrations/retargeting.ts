// Escalón 4 de la escalera: cuando el motor elige retargeting, el huésped entra al público del motor
// de contacto de su alojamiento hasta el cierre de la ventana del pedido. La subida a Meta la hace
// syncAudiences (audiences-sync.ts), que solo sube a quien tiene permiso de anuncios y ninguna baja.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

/** Nombre del público que usa el motor de contacto en cada alojamiento. */
export const MOTOR_AUDIENCE = "Motor de contacto";

export async function addToRetargeting(
  db: Db,
  input: { orgId: string; propertyId: string; guestId: string; until: Date },
): Promise<{ audienceId: string }> {
  const { data: audience, error } = await db
    .from("retargeting_audiences")
    .upsert(
      {
        org_id: input.orgId,
        property_id: input.propertyId,
        name: MOTOR_AUDIENCE,
      },
      { onConflict: "property_id,name" },
    )
    .select("id")
    .single();
  if (error || !audience)
    throw new Error(`públicos: ${error?.message ?? "sin público"}`);
  // Si ya estaba, se queda hasta la fecha más lejana.
  const { data: current } = await db
    .from("retargeting_members")
    .select("until")
    .eq("audience_id", audience.id)
    .eq("guest_id", input.guestId)
    .maybeSingle();
  const until =
    current?.until && new Date(current.until) > input.until
      ? current.until
      : input.until.toISOString();
  const { error: memberError } = await db.from("retargeting_members").upsert(
    {
      audience_id: audience.id,
      guest_id: input.guestId,
      org_id: input.orgId,
      until,
    },
    { onConflict: "audience_id,guest_id" },
  );
  if (memberError) throw new Error(`públicos: ${memberError.message}`);
  return { audienceId: audience.id };
}
