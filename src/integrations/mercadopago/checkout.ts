// Link de pago de la seña con Mercado Pago Checkout Pro. Hasta el día 7 funciona solo en modo
// simulado (MP_MODE distinto de "live"): devuelve una página propia que muestra la cotización y
// aclara que el pago es de prueba. El día 7 se reemplaza por la preferencia real de Checkout Pro.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "http://localhost:3000";
}

export function isMercadoPagoMock(): boolean {
  return process.env.MP_MODE !== "live";
}

export type PaymentLink = { url: string; expiresAt: string; simulated: boolean };

/** Crea (o reutiliza) el link de seña de una cotización vigente. */
export async function createDepositLink(db: Db, quoteId: string): Promise<PaymentLink | null> {
  const { data: quote } = await db.from("quotes").select("id, valid_until, payment_link, status").eq("id", quoteId).maybeSingle();
  if (!quote || quote.status === "paid" || quote.status === "expired") return null;
  const expiresAt = quote.valid_until ?? new Date(Date.now() + 48 * 3_600_000).toISOString();
  if (quote.payment_link) return { url: quote.payment_link, expiresAt, simulated: isMercadoPagoMock() };
  if (!isMercadoPagoMock()) throw new Error("Mercado Pago real se conecta el día 7");
  const url = `${appUrl()}/r/pago/${quote.id}`;
  await db.from("quotes").update({ payment_link: url }).eq("id", quote.id);
  return { url, expiresAt, simulated: true };
}
