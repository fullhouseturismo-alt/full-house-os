// Lo que ya pidió: qué, cuánto y si falta pagarlo.
import { ActionForm, type ActionResult } from "@/components/desk/action-form";
import { Section } from "@/components/desk/parts";
import type { GuestOrder } from "@/lib/guest-offers";
import { formatMoney } from "@/lib/money";

export function GuestOrders({
  token,
  orders,
  simulate,
  returned,
}: {
  token: string;
  orders: GuestOrder[];
  simulate: (fd: FormData) => Promise<ActionResult>;
  /** Volvió de Mercado Pago: "aprobado", "pendiente" o "rechazado". */
  returned: string | null;
}) {
  if (!orders.length) return null;
  const pending = orders.some((o) => o.payUrl);
  return (
    <Section title="Tus pedidos" testId="guest-orders">
      {returned && pending && (
        <p className="mb-3 rounded-lg border border-border px-3 py-2 text-sm">
          {returned === "rechazado"
            ? "El pago no se completó. Podés probar de nuevo o pagarlo en recepción."
            : "Estamos registrando tu pago. En un momento lo vas a ver acá."}
        </p>
      )}
      <ul className="divide-y divide-border">
        {orders.map((o) => (
          <li
            key={o.id}
            className="space-y-2 py-3 text-sm first:pt-0 last:pb-0"
          >
            <div className="flex justify-between gap-3">
              <span className="font-medium wrap-anywhere">
                {o.name || "Pedido"}
              </span>
              <span className="shrink-0 tabular-nums">
                {formatMoney(o.totalCents, o.currency)}
              </span>
            </div>
            <p className="text-muted-foreground">
              {o.delivered ? "Entregado" : "Recibido"},{" "}
              {o.paid
                ? "pagado"
                : o.payUrl
                  ? "falta pagarlo"
                  : "está en tu cuenta"}
            </p>
            {o.payUrl &&
              (o.simulated ? (
                <ActionForm
                  action={simulate}
                  submit="Simular el pago"
                  variant="outline"
                  hidden={{ token, orderId: o.id }}
                  testId="order-pay"
                >
                  <p className="rounded-lg bg-warning/25 px-3 py-2">
                    Pago de prueba: Mercado Pago está simulado. No se cobra
                    nada.
                  </p>
                </ActionForm>
              ) : (
                <a
                  href={o.payUrl}
                  className="inline-flex h-11 items-center rounded-lg bg-primary px-4 font-medium text-primary-foreground"
                  data-testid="order-pay"
                >
                  Pagar con Mercado Pago
                </a>
              ))}
          </li>
        ))}
      </ul>
    </Section>
  );
}
