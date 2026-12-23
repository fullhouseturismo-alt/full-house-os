"use server";
// Confirmar transferencia: una persona del hotel (dueño, encargado o recepción) valida que entró
// la seña por transferencia y corre el flujo de seña (pago, candado, reserva y avisos).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { confirmTransfer } from "@/domain/pms/deposit";
import { INVENTORY_ERROR_TEXT } from "@/domain/pms/inventory";
import { depositNotices } from "@/integrations/deposit-notices";
import { appUrl } from "@/integrations/mercadopago";
import { getPanelContext } from "@/lib/auth";
import { parseMoneyToCents } from "@/lib/money";
import { canConfirmPayments } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export type TransferState = { ok: boolean; message: string | null };

const Input = z.object({
  quoteId: z.uuid(),
  amount: z.string().trim().min(1).max(30),
  confirm: z.literal("on"),
});

export async function confirmTransferAction(
  _prev: TransferState,
  formData: FormData,
): Promise<TransferState> {
  const parsed = Input.safeParse({
    quoteId: formData.get("quoteId"),
    amount: formData.get("amount"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success)
    return {
      ok: false,
      message: "Completá el monto y marcá que verificaste la transferencia.",
    };
  const cents = parseMoneyToCents(parsed.data.amount);
  if (cents === null || cents <= 0n)
    return {
      ok: false,
      message: "El monto no es válido. Ejemplo: 45.000 o 45000,50",
    };

  const ctx = await getPanelContext();
  const supabase = await createClient();
  // RLS con la sesión: si no la ve, no es de su hotel.
  const { data: quote } = await supabase
    .from("quotes")
    .select("id, org_id, property_id, status")
    .eq("id", parsed.data.quoteId)
    .maybeSingle();
  if (!quote || !canConfirmPayments(ctx, quote.org_id, quote.property_id))
    return {
      ok: false,
      message: "No tenés permiso para confirmar cobros de este alojamiento.",
    };
  if (quote.status === "paid")
    return { ok: false, message: "Esa seña ya estaba registrada." };

  const db = createServiceClient();
  const outcome = await confirmTransfer(
    db,
    {
      quoteId: quote.id,
      orgId: quote.org_id,
      amountCents: Number(cents),
      userId: ctx.user.id,
      userLabel: ctx.user.email || undefined,
      appBaseUrl: appUrl(),
    },
    depositNotices(db),
  );
  revalidatePath("/bandeja");
  switch (outcome.status) {
    case "confirmed":
      return {
        ok: true,
        message: outcome.guestNotified
          ? "Listo: reserva confirmada y le avisamos al huésped."
          : "Listo: reserva confirmada. No se pudo avisar por el chat; escribile vos.",
      };
    case "no_room":
      return {
        ok: false,
        message: `Pago registrado, pero la reserva NO se confirmó: ${INVENTORY_ERROR_TEXT[outcome.error]} Quedó una tarea urgente.`,
      };
    case "duplicate":
    case "in_progress":
      return { ok: false, message: "Esa transferencia ya estaba registrada." };
    case "rejected":
      return {
        ok: false,
        message: "No se pudo registrar: revisá la cotización.",
      };
  }
}
