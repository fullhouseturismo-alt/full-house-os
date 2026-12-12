// Tipos de unidad, unidades y planes del alojamiento para los formularios de reservas.
import "server-only";
import type { FormRatePlan, FormUnitType } from "@/components/pms/reservation-form";
import { createClient } from "@/lib/supabase/server";

/** Texto de la política de cancelación guardada en el plan ({ texto } o { text }). */
export function policyText(policy: unknown): string | null {
  if (typeof policy === "string") return policy || null;
  if (policy && typeof policy === "object") {
    const p = policy as Record<string, unknown>;
    const t = p.texto ?? p.text ?? p.summary;
    if (typeof t === "string" && t.trim()) return t.trim();
  }
  return null;
}

export async function loadCatalog(propertyId: string): Promise<{
  unitTypes: FormUnitType[];
  ratePlans: FormRatePlan[];
}> {
  const supabase = await createClient();
  const [types, units, plans] = await Promise.all([
    supabase
      .from("unit_types")
      .select("id, name, max_occupancy")
      .eq("property_id", propertyId)
      .order("sort_order")
      .order("name"),
    supabase
      .from("units")
      .select("id, name, unit_type_id")
      .eq("property_id", propertyId)
      .eq("active", true)
      .order("name"),
    supabase
      .from("rate_plans")
      .select("id, name, deposit_pct, cancellation_policy")
      .eq("property_id", propertyId)
      .eq("active", true)
      .order("name"),
  ]);
  return {
    unitTypes: (types.data ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      maxOccupancy: t.max_occupancy,
      units: (units.data ?? [])
        .filter((u) => u.unit_type_id === t.id)
        .map((u) => ({ id: u.id, name: u.name })),
    })),
    ratePlans: (plans.data ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      depositPct: Number(p.deposit_pct),
      policy: policyText(p.cancellation_policy),
    })),
  };
}
