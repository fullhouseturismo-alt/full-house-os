// Colores y marcas de reservas compartidos entre calendario, lista y detalle. Verde, amarillo y
// rojo solo para estados; el canal se marca con una sigla, no con color.
import type { Database } from "@/lib/supabase/database.types";

type Status = Database["public"]["Enums"]["reservation_status"];
type Channel = Database["public"]["Enums"]["booking_channel"];

/** Barra del calendario por estado. */
export const STATUS_BAR: Record<Status, string> = {
  tentative:
    "border border-dashed border-warning bg-warning/25 text-foreground",
  confirmed: "border border-success/70 bg-success/20 text-foreground",
  checked_in: "border border-foreground bg-foreground text-background",
  checked_out: "border border-border bg-muted text-muted-foreground",
  cancelled: "border border-destructive/40 bg-destructive/10 text-destructive",
  no_show: "border border-destructive/40 bg-destructive/10 text-destructive",
};

/** Etiqueta de estado en listas y detalle. */
export const STATUS_BADGE: Record<Status, string> = {
  tentative: "border-warning/60 bg-warning/15",
  confirmed: "border-success/50 bg-success/10",
  checked_in: "border-foreground bg-foreground text-background",
  checked_out: "border-border",
  cancelled: "border-destructive/40 bg-destructive/10 text-destructive",
  no_show: "border-destructive/40",
};

/** Sigla del canal en la barra. Los directos no llevan sigla. */
export const CHANNEL_SHORT: Partial<Record<Channel, string>> = {
  booking: "B",
  airbnb: "A",
  expedia: "E",
  despegar: "D",
  google: "G",
  agoda: "AG",
  hostelworld: "H",
  agency: "AC",
  other: "O",
};

export function isOtaChannel(c: Channel): boolean {
  return !c.startsWith("direct_") && c !== "walk_in";
}
