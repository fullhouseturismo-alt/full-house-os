// Pedidos de extras de los huéspedes: qué pidieron, si está pago y si se entregó.
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { Fold, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import { orderName } from "@/domain/offers/order-name";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import { getDesk } from "@/lib/desk";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { CONCIERGE_TABS } from "../tabs";
import { cancelOrderAction } from "./actions";

export const metadata: Metadata = { title: "Pedidos" };

const STATUS: Record<string, string> = {
  requested: "Por entregar",
  confirmed: "Por entregar",
  delivered: "Entregado",
  cancelled: "Anulado",
};

export default async function PedidosPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p)
    return <EmptyState title="Pedidos" description="Elegí un alojamiento." />;
  const db = await createClient();
  const [{ data }, desk] = await Promise.all([
    db
      .from("orders")
      .select(
        "id, items, total_cents, currency, status, payment, paid_at, service_date, created_at, guests(id, display_name), reservations(reservation_units(active, units(name)))",
      )
      .eq("property_id", p.id)
      .order("created_at", { ascending: false })
      .limit(100),
    getDesk(p.id),
  ]);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Pedidos"
        description="Los extras que sumaron tus huéspedes. Se entregan desde Limpieza y mantenimiento, con el botón Hecho."
      />
      <Tabs items={CONCIERGE_TABS} current="/conserje/pedidos" />
      {!data?.length ? (
        <p className="mt-5 text-sm text-muted-foreground">
          Todavía no hay pedidos. Cuando un huésped sume algo, aparece acá.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-border rounded-xl border border-border bg-card">
          {data.map((o) => {
            const unit = o.reservations?.reservation_units.find((u) => u.active)
              ?.units?.name;
            const open = o.status === "requested" || o.status === "confirmed";
            const paid = o.paid_at
              ? "pagado con Mercado Pago"
              : o.payment === "mercadopago"
                ? "eligió Mercado Pago y todavía no pagó"
                : "en su cuenta";
            return (
              <li
                key={o.id}
                className="space-y-2 p-4 text-sm"
                data-testid="order-row"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="text-base font-medium wrap-anywhere">
                    {orderName(o.items)}
                  </p>
                  <p className="font-medium tabular-nums">
                    {formatMoney(
                      o.total_cents,
                      o.currency === "USD" ? "USD" : "ARS",
                    )}
                  </p>
                </div>
                <p className="text-muted-foreground">
                  {o.guests ? (
                    <Link
                      href={`/huespedes/${o.guests.id}`}
                      className="underline underline-offset-2"
                    >
                      {o.guests.display_name ?? "Huésped"}
                    </Link>
                  ) : (
                    "Sin huésped"
                  )}
                  {unit ? ` · ${unit}` : ""} · pedido el{" "}
                  {formatDateTime(o.created_at)}
                  {o.service_date
                    ? ` · para el ${formatDate(`${o.service_date}T12:00:00Z`)}`
                    : ""}
                </p>
                <p>
                  {STATUS[o.status] ?? o.status}
                  {o.status !== "cancelled" && `, ${paid}`}
                </p>
                {open && desk && (
                  <Fold title="Anular" testId="order-cancel">
                    <ActionForm
                      action={cancelOrderAction}
                      submit="Anular el pedido"
                      variant="destructive"
                      hidden={{ propertyId: p.id, orderId: o.id }}
                      testId="order-cancel-form"
                    >
                      <Input
                        name="reason"
                        aria-label="Motivo"
                        placeholder="Motivo"
                        required
                        minLength={3}
                        maxLength={200}
                      />
                    </ActionForm>
                  </Fold>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
