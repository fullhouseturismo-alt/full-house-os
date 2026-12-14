// Punto de entrada de Pxsol: elige el lector según PXSOL_MODE (mock por omisión) y la clave del
// hotel en Vault (integrations.provider = 'pxsol', secret_id). En live sin clave, falla claro.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { livePxsolReader } from "./client";
import { mockPxsolReader } from "./mock";
import { PxsolError, type PxsolReader } from "./types";

type Db = SupabaseClient<Database>;

export type PxsolMode = "mock" | "live";

export function pxsolMode(): PxsolMode {
  return process.env.PXSOL_MODE === "live" ? "live" : "mock";
}

/** Lector de Pxsol para un alojamiento. roomTypeIds son los ids de Pxsol mapeados (los usa el simulado). */
export async function pxsolFor(
  db: Db,
  propertyId: string,
  roomTypeIds: string[],
): Promise<PxsolReader> {
  if (pxsolMode() === "mock") return mockPxsolReader(propertyId, roomTypeIds);
  const { data: integration } = await db
    .from("integrations")
    .select("secret_id, status")
    .eq("property_id", propertyId)
    .eq("provider", "pxsol")
    .maybeSingle();
  if (!integration?.secret_id || integration.status === "disconnected")
    throw new PxsolError("El alojamiento no tiene la clave de Pxsol cargada");
  const { data: key, error } = await db.rpc("read_secret", {
    p_id: integration.secret_id,
  });
  if (error || !key)
    throw new PxsolError("No se pudo leer la clave de Pxsol del alojamiento");
  return livePxsolReader(key);
}

export { PxsolError } from "./types";
export type { PxsolReader, PxsolReservation } from "./types";
