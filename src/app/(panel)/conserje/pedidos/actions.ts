"use server";
// Anular un pedido: lo saca de la cuenta con un ajuste y da de baja su tarea.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDesk, NO_DESK, type FormResult } from "@/lib/desk";
import { createServiceClient } from "@/lib/supabase/service";

export async function cancelOrderAction(fd: FormData): Promise<FormResult> {
  const p = z
    .object({
      propertyId: z.uuid(),
      orderId: z.uuid(),
      reason: z.string().trim().min(3).max(200),
    })
    .safeParse(Object.fromEntries(fd));
  if (!p.success)
    return { ok: false, message: "Contá en pocas palabras por qué se anula." };
  const desk = await getDesk(p.data.propertyId);
  if (!desk) return { ok: false, message: NO_DESK };
  const db = createServiceClient();
  const { data: o } = await db
    .from("orders")
    .select("id, paid_at")
    .eq("id", p.data.orderId)
    .eq("property_id", desk.propertyId)
    .maybeSingle();
  if (!o) return { ok: false, message: "No encontré ese pedido." };
  const { error } = await db.rpc("cancel_guest_order", {
    p_order_id: o.id,
    p_reason: p.data.reason,
    p_user: desk.userId,
  });
  if (error)
    return {
      ok: false,
      message: error.message.includes("pedido_entregado")
        ? "Ese pedido ya se entregó. Si hay que descontarlo, cargá un ajuste en su cuenta."
        : "No se pudo anular. Probá de nuevo.",
    };
  revalidatePath("/conserje/pedidos");
  return {
    ok: true,
    message: o.paid_at
      ? "Anulado. Ya estaba pagado: cargá la devolución en su cuenta."
      : "Anulado.",
  };
}
