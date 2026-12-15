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
import { getPanelContext } from "@/lib/auth";
import { formatLongDate } from "@/lib/dates";
import { onlyOps } from "@/lib/ops";

export const metadata: Metadata = { title: "Inicio" };

export default async function InicioPage() {
  const ctx = await getPanelContext();
  if (ctx.properties.length > 0 && onlyOps(ctx)) redirect("/operaciones");
  const hoy = formatLongDate(new Date());

  return (
    <div className="mx-auto max-w-5xl">
      <p className="text-sm text-muted-foreground first-letter:uppercase">
        {hoy}
      </p>
      <h1 className="mt-1 text-3xl font-semibold">
        {ctx.current ? ctx.current.name : "Bienvenido a Full House OS"}
      </h1>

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
