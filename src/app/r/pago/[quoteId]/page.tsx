// Página pública de la seña. Con Mercado Pago simulado muestra el botón de pago de prueba (corre el
// mismo flujo que el webhook real). Con Mercado Pago real es la página de vuelta del checkout:
// muestra el estado y, si todavía no pagó, el botón para ir a pagar.
// El id de la cotización es un uuid imposible de adivinar; no muestra datos del huésped.
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { canSimulatePayment } from "@/integrations/mercadopago/checkout";
import { depositLinkActive } from "@/domain/sales/deposit-link";
import { formatMoney } from "@/lib/money";
import { createServiceReader } from "@/lib/supabase/server";
import { simulateDepositAction } from "./actions";

export const metadata: Metadata = {
  title: "Seña de tu reserva",
  robots: { index: false },
};

const UUID = /^[0-9a-f-]{36}$/;

export default async function PagoPage({
  params,
  searchParams,
}: PageProps<"/r/pago/[quoteId]">) {
  const { quoteId } = await params;
  const estado = (await searchParams).estado;
  // Link que da "Probar como huésped" en la pantalla Asistente.
  if (quoteId === "prueba")
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
        <h1 className="font-heading text-2xl font-semibold">Link de prueba</h1>
        <p className="text-sm text-muted-foreground">
          Salió de &quot;Probar como huésped&quot;. En una conversación real, acá
          la persona ve el resumen de su reserva y paga la seña.
        </p>
      </main>
    );
  if (!UUID.test(quoteId)) notFound();
  const db = await createServiceReader();
  const { data: q } = await db
    .from("quotes")
    .select(
      "total_cents, deposit_cents, currency, items, valid_until, status, payment_link, payment_link_expires_at, created_by_type, properties(name, slug, is_demo)",
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!q) notFound();
  const simulated = canSimulatePayment(q.properties?.is_demo);
  // Las reservas que empezaron en la web del hotel se terminan ahí, con su marca y en su idioma.
  if (q.created_by_type === "web" && q.properties)
    redirect(
      `/r/${q.properties.slug}/reserva/${quoteId}${typeof estado === "string" ? `?estado=${encodeURIComponent(estado)}` : ""}`,
    );
  const active = depositLinkActive(q);
  const items = (q.items ?? {}) as Record<string, unknown>;
  const currency = q.currency === "USD" ? "USD" : "ARS";
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      {simulated && (
        <p className="rounded-lg bg-warning/25 px-3 py-2 text-sm">
          Pago de prueba: Mercado Pago está simulado. No se cobra nada.
        </p>
      )}
      <h1 className="font-heading text-2xl font-semibold">
        {q.properties?.name}
      </h1>
      <dl
        className="space-y-2 rounded-xl border border-border bg-card p-4 text-sm"
        data-testid="quote-summary"
      >
        <Row label="Unidad" value={String(items.unit_type ?? "")} />
        <Row
          label="Fechas"
          value={`${String(items.check_in ?? "")} al ${String(items.check_out ?? "")}`}
        />
        <Row label="Total" value={formatMoney(q.total_cents, currency)} />
        <Row label="Seña" value={formatMoney(q.deposit_cents, currency)} />
        {q.created_by_type === "ai" && active && q.payment_link_expires_at ? (
          <Row
            label="Te la guardamos hasta las"
            value={new Date(q.payment_link_expires_at).toLocaleTimeString(
              "es-AR",
              {
                timeZone: "America/Argentina/Buenos_Aires",
                hour: "2-digit",
                minute: "2-digit",
                hourCycle: "h23",
              },
            )}
          />
        ) : (
          q.valid_until && (
            <Row
              label="Precio válido hasta"
              value={new Date(q.valid_until).toLocaleString("es-AR", {
                timeZone: "America/Argentina/Buenos_Aires",
              })}
            />
          )
        )}
      </dl>
      {q.status === "paid" ? (
        <p
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
          data-testid="deposit-paid"
        >
          {simulated
            ? "Seña registrada (pago de prueba)."
            : "Recibimos tu seña. Te escribimos por el mismo chat con la confirmación."}
        </p>
      ) : q.status === "sent" &&
        !active &&
        estado !== "aprobado" &&
        estado !== "pendiente" ? (
        <p
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
          data-testid="link-expired"
        >
          Este link venció: la unidad se guarda 15 minutos mientras pagás.
          Escribinos por el mismo chat y, si sigue libre, te mandamos uno nuevo.
        </p>
      ) : q.status === "sent" && simulated ? (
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
      ) : q.status === "sent" &&
        (estado === "aprobado" || estado === "pendiente") ? (
        <p
          className="rounded-lg border border-border bg-card px-3 py-2 text-sm"
          data-testid="deposit-processing"
        >
          {estado === "aprobado"
            ? "Mercado Pago aprobó tu pago. Lo estamos registrando: en un momento te llega la confirmación."
            : "Tu pago quedó pendiente en Mercado Pago. Cuando se acredite te llega la confirmación."}
        </p>
      ) : q.status === "sent" && q.payment_link ? (
        <>
          {estado === "rechazado" && (
            <p className="text-sm text-destructive">
              El pago no se completó. Podés probar de nuevo.
            </p>
          )}
          <a
            href={q.payment_link}
            className="w-full rounded-lg bg-primary px-4 py-2.5 text-center text-sm font-medium text-primary-foreground"
            data-testid="pay-deposit"
          >
            Pagar la seña con Mercado Pago
          </a>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Esta cotización ya no está vigente.
        </p>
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
