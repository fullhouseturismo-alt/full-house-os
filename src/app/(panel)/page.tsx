import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { OwnerPanel } from "@/components/revenue/owner-panel";
import { DemoNote } from "@/components/revenue/parts";
import { loadAlerts } from "@/domain/alerts/load";
import { monthOf, shiftMonth } from "@/domain/revenue/panel";
import { CONVERSION_KINDS } from "@/domain/conversions/mapping";
import { getPanelContext } from "@/lib/auth";
import { formatLongDate, toLocalDateString } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { onlyOps } from "@/lib/ops";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { loadOutlook, loadPanel } from "./revenue/data";

export const metadata: Metadata = { title: "Inicio" };

/** Conversiones que una plataforma rechazó en los últimos 7 días. */
async function rejectedConversions(propertyId: string): Promise<number> {
  const { count } = await (
    await createClient()
  )
    .from("outbox")
    .select("id", { count: "exact", head: true })
    .eq("property_id", propertyId)
    .eq("status", "dead")
    .in("kind", [...CONVERSION_KINDS])
    .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString());
  return count ?? 0;
}

/** Accesos de quien trabaja en recepción o ventas, que no ve los números del negocio. */
const SHORTCUTS = [
  { href: "/bandeja", label: "Bandeja", text: "Consultas para responder" },
  {
    href: "/calendario",
    label: "Calendario",
    text: "Qué está libre y qué está vendido",
  },
  {
    href: "/recepcion",
    label: "Recepción",
    text: "Quién llega y quién se va hoy",
  },
  { href: "/reservas", label: "Reservas", text: "Buscar o cargar una reserva" },
];

async function loadOwner(propertyId: string) {
  const db = await createClient();
  const today = toLocalDateString(new Date());
  const month = monthOf("", today);
  const prev = monthOf(shiftMonth(month.key, -1), today);
  const [now, before, outlook, alerts] = await Promise.all([
    loadPanel(db, propertyId, month.from, month.to),
    loadPanel(db, propertyId, prev.from, prev.to),
    loadOutlook(db, propertyId),
    loadAlerts(db, propertyId),
  ]);
  return { month: month.key, now, before, outlook, alerts: alerts.active };
}

export default async function InicioPage() {
  const ctx = await getPanelContext();
  if (ctx.properties.length > 0 && onlyOps(ctx)) redirect("/operaciones");
  const hoy = formatLongDate(new Date());
  const owner =
    ctx.current && (await canSeeFinance(ctx, ctx.current))
      ? await loadOwner(ctx.current.id)
      : null;
  const rejected =
    ctx.current && canManage(ctx, ctx.current.orgId, ctx.current.id)
      ? await rejectedConversions(ctx.current.id)
      : 0;

  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-sm text-muted-foreground first-letter:uppercase">
        {hoy}
      </p>
      <h1 className="mt-1 text-3xl font-semibold">
        {ctx.current ? ctx.current.name : "Bienvenido a Full House OS"}
      </h1>
      {rejected > 0 && (
        <div
          role="alert"
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm"
        >
          <p>
            {rejected === 1
              ? "Una conversión no llegó a su plataforma."
              : `${rejected} conversiones no llegaron a su plataforma.`}
          </p>
          <ButtonLink variant="outline" size="sm" href="/conversiones">
            Ver qué pasó
          </ButtonLink>
        </div>
      )}

      {ctx.properties.length === 0 ? (
        <EmptyState
          className="mt-8"
          title="Todavía no hay alojamientos"
          description={
            ctx.isAgencyAdmin || ctx.roles.some((r) => r.role === "owner")
              ? "Creá el primero para empezar a cargar unidades, tarifas y reservas."
              : "Pedile a Full House o al dueño del hotel que te sume a un alojamiento."
          }
          action={
            (ctx.isAgencyAdmin ||
              ctx.roles.some((r) => r.role === "owner")) && (
              <ButtonLink href="/alojamientos/nuevo">
                Crear alojamiento
              </ButtonLink>
            )
          }
        />
      ) : (
        <div className="mt-6">
          {ctx.current?.isDemo && (
            <div className="mb-4">
              <DemoNote />
            </div>
          )}
          {owner ? (
            <OwnerPanel {...owner} />
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2" data-testid="accesos">
              {SHORTCUTS.map((x) => (
                <li key={x.href}>
                  <Link
                    href={x.href}
                    className="block rounded-xl border border-border bg-card p-4 hover:bg-muted"
                  >
                    <span className="block font-medium">{x.label}</span>
                    <span className="text-sm text-muted-foreground">
                      {x.text}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
