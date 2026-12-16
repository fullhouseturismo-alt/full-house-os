// Último paso de la demo: calcula de qué anuncio vino cada consulta con la misma función que usa la app,
// también las que no señaron. Sin esto la tasa de calificada a seña daría casi 100%.
import { createClient } from "@supabase/supabase-js";
import { computeAttribution } from "@/domain/attribution/compute";
import type { Database } from "@/lib/supabase/database.types";

async function main() {
  const db = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SECRET_KEY!,
    { auth: { persistSession: false } },
  );
  const { data, error } = await db
    .from("properties")
    .select("id, org_id, is_demo")
    .eq("name", "Complejo Sierras Demo")
    .single();
  if (error) throw error;
  if (!data.is_demo) throw new Error("Ese alojamiento no es de demostración");
  console.log(
    "Atribución de la demo",
    // Mira hacia atrás desde el final de los datos de la demo, para alcanzar los 4 meses.
    await computeAttribution(db, {
      orgId: data.org_id,
      propertyId: data.id,
      now: new Date(Date.now() - 30 * 86_400_000),
    }),
    await computeAttribution(db, { orgId: data.org_id, propertyId: data.id }),
  );
}
void main();
