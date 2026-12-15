// Dirección pública de las fotos del alojamiento (carpeta property-photos de Supabase).
import { publicEnv } from "@/lib/env";

export const PHOTOS_BUCKET = "property-photos";

export function photoUrl(path: string): string {
  return `${publicEnv.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${PHOTOS_BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
