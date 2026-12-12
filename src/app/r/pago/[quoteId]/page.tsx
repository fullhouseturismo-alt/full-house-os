// Página pública del link de seña mientras Mercado Pago está en modo simulado (hasta el día 7).
// El id de la cotización es un uuid imposible de adivinar; no muestra datos del huésped.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { formatMoney } from "@/lib/money";
import { createServiceClient } from "@/lib/supabase/service";
import { simulateDepositAction } from "./actions";

export const metadata: Metadata = { title: "Seña de tu reserva", robots: { index: false } };

const UUID = /^[0-9a-f-]{36}$/;

export default async function PagoSimuladoPage({ params }: PageProps<"/r/pago/[quoteId]">) {
  const { quoteId } = await params;
  if (!UUID.test(quoteId)) notFound();
  const db = createServiceClient();
  const { data: q } = await db
    .from("quotes")
    .select("total_cents, deposit_cents, currency, items, valid_until, status, properties(name)")
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) notFound();
  const items = (q.items ?? {}) as Record<string, unknown>;
  const currency = q.currency === "USD" ? "USD" : "ARS";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <p className="rounded-lg bg-warning/25 px-3 py-2 text-sm">Pago de prueba: Mercado Pago se conecta más adelante. No se cobra nada.</p>
      <h1 className="font-heading text-2xl font-semibold">{q.properties?.name}</h1>
      <dl className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm" data-testid="quote-summary">
        <Row label="Unidad" value={String(items.unit_type ?? "")} />
        <Row label="Fechas" value={`${String(items.check_in ?? "")} al ${String(items.check_out ?? "")}`} />
        <Row label="Total" value={formatMoney(q.total_cents, currency)} />
        <Row label="Seña" value={formatMoney(q.deposit_cents, currency)} />
        {q.valid_until && <Row label="Válida hasta" value={new Date(q.valid_until).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} />}
      </dl>
      {q.status === "paid" ? (
        <p className="rounded-lg border border-border bg-card px-3 py-2 text-sm" data-testid="deposit-paid">
          Seña registrada (pago de prueba).
        </p>
      ) : q.status === "sent" ? (
        <form action={simulateDepositAction}>
          <input type="hidden" name="quoteId" value={quoteId} />
          <button
            type="submit"
            className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground"
            data-testid="simulate-deposit"
          >
            Simular pago de la seña
          </button>
        </form>
      ) : (
        <p className="text-sm text-muted-foreground">Esta cotización ya no está vigente.</p>
      )}
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
