"use server";
// Pago de prueba de la seña (solo con Mercado Pago simulado). Corre el MISMO flujo de seña que el
// webhook real (pago, candado, reserva, avisos), con el evento como HIPÓTESIS y sin conversiones.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { settleDeposit } from "@/domain/pms/deposit";
import { depositNotices } from "@/integrations/deposit-notices";
import {
  appUrl,
  canSimulatePayment,
} from "@/integrations/mercadopago/checkout";
import { createServiceReader } from "@/lib/supabase/server";

export async function simulateDepositAction(formData: FormData): Promise<void> {
  const parsed = z.uuid().safeParse(formData.get("quoteId"));
  if (!parsed.success) return;
  const db = await createServiceReader();
  const { data: q } = await db
    .from("quotes")
    .select("id, deposit_cents, currency, status, properties(is_demo)")
    .eq("id", parsed.data)
    .maybeSingle();
  if (!q || q.status !== "sent") return;
  if (!canSimulatePayment(q.properties?.is_demo)) return;
  await settleDeposit(
    db,
    {
      quoteId: q.id,
      provider: "mercadopago",
      providerPaymentId: `mock-${q.id}`,
      amountCents: Number(q.deposit_cents),
      currency: q.currency === "USD" ? "USD" : "ARS",
      methodDetail: "pago de prueba",
      simulated: true,
      appBaseUrl: appUrl(),
    },
    depositNotices(db),
  );
  revalidatePath(`/r/pago/${q.id}`);
}
