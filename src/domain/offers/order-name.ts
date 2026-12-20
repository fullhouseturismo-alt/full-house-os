// Nombre de un pedido para mostrar: "Desayuno serrano x2, Kit de asado".
import type { Json } from "@/lib/supabase/database.types";

export function orderName(items: Json): string {
  const names = (Array.isArray(items) ? items : []).flatMap((i) => {
    if (
      !i ||
      typeof i !== "object" ||
      Array.isArray(i) ||
      typeof i.name !== "string"
    )
      return [];
    const q = Number(i.quantity ?? 1);
    return [q > 1 ? `${i.name} x${q}` : i.name];
  });
  return names.join(", ") || "Pedido";
}
