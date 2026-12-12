"use server";
// Pago de prueba de la seña (solo con Mercado Pago simulado): marca la cotización como pagada,
// anota deposit_paid y cancela los seguimientos. El día 7 lo reemplaza el webhook real.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { markQuotePaid } from "@/domain/sales/quotes";
import { isMercadoPagoMock } from "@/integrations/mercadopago/checkout";
import { createServiceClient } from "@/lib/supabase/service";

export async function simulateDepositAction(formData: FormData): Promise<void> {
  if (!isMercadoPagoMock()) return;
  const parsed = z.uuid().safeParse(formData.get("quoteId"));
  if (!parsed.success) return;
  await markQuotePaid(createServiceClient(), parsed.data, { simulated: true });
  revalidatePath(`/r/pago/${parsed.data}`);
}
