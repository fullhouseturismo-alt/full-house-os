// Datos de la sección iCal de la pantalla de canales: por unidad, los calendarios que se importan
// (con último sync y error) y el link de exportación. Lee con la sesión del usuario (RLS).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

/** Ruta pública del calendario de exportación. */
export function icalExportPath(token: string): string {
  return `/api/ical/${token}.ics`;
}

export function icalExportUrl(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/$/, "")}${icalExportPath(token)}`;
}

export type IcalFeedData = {
  id: string;
  url: string;
  lastSyncedAt: string | null;
  lastError: string | null;
};

export type IcalUnitData = {
  unitId: string;
  unitName: string;
  unitTypeId: string;
  typeName: string;
  imports: IcalFeedData[];
  /** Token del link de exportación general de la unidad (null si todavía no se creó). */
  exportToken: string | null;
};

export async function loadIcalUnits(
  db: Db,
  propertyId: string,
): Promise<IcalUnitData[]> {
  const [{ data: units }, { data: feeds }] = await Promise.all([
    db
      .from("units")
      .select("id, name, unit_type_id, unit_types(name)")
      .eq("property_id", propertyId)
      .eq("active", true)
      .order("name"),
    db
      .from("ical_feeds")
      .select(
        "id, unit_id, direction, url, export_token, last_synced_at, last_error, created_at",
      )
      .eq("property_id", propertyId)
      .order("created_at"),
  ]);
  return (units ?? []).map((u) => {
    const mine = (feeds ?? []).filter((f) => f.unit_id === u.id);
    return {
      unitId: u.id,
      unitName: u.name,
      unitTypeId: u.unit_type_id,
      typeName: u.unit_types?.name ?? "",
      imports: mine
        .filter((f) => f.direction === "import" && f.url)
        .map((f) => ({
          id: f.id,
          url: f.url!,
          lastSyncedAt: f.last_synced_at,
          lastError: f.last_error,
        })),
      exportToken:
        mine.find((f) => f.direction === "export")?.export_token ?? null,
    };
  });
}
