import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CONVERSION_KINDS } from "@/domain/conversions/mapping";
import { getPanelContext } from "@/lib/auth";
import { formatLongDate } from "@/lib/dates";
import { onlyOps } from "@/lib/ops";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Inicio" };

/** Conversiones que una plataforma rechazó en los últimos 7 días. */
async function rejectedConversions(propertyId: string): Promise<number> {
  const { count } = await (await createClient())
    .from("outbox")
    .select("id", { count: "exact", head: true })
    .eq("property_id", propertyId)
    .eq("status", "dead")
    .in("kind", [...CONVERSION_KINDS])
    .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString());
  return count ?? 0;
}

export default async function InicioPage() {
  const ctx = await getPanelContext();
  if (ctx.properties.length > 0 && onlyOps(ctx)) redirect("/operaciones");
  const hoy = formatLongDate(new Date());
  const rejected =
    ctx.current && canManage(ctx, ctx.current.orgId, ctx.current.id)
      ? await rejectedConversions(ctx.current.id)
      : 0;

  return (
    <div className="mx-auto max-w-5xl">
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
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Lo que ya anda</CardTitle>
              <CardDescription>
                Entrada con link, alojamientos y separación entre hoteles.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ButtonLink variant="outline" href="/alojamientos">
                Ver alojamientos
              </ButtonLink>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Lo que viene</CardTitle>
              <CardDescription>
                Bandeja de WhatsApp, asistente de ventas, calendario y reservas.
                Los módulos se habilitan en la barra a medida que se construyen.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      )}
    </div>
  );
}
