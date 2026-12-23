import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPanelContext } from "@/lib/auth";
import { NewPropertyForm } from "./new-property-form";

export const metadata: Metadata = { title: "Nuevo alojamiento" };

export default async function NuevoAlojamientoPage() {
  const ctx = await getPanelContext();
  const canCreate =
    ctx.isAgencyAdmin || ctx.roles.some((r) => r.role === "owner");
  if (!canCreate) redirect("/alojamientos");

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-3xl font-semibold">Nuevo alojamiento</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Con esto alcanza para crearlo. Después, la puesta en marcha te lleva
        paso por paso con lo que falta.
      </p>
      <NewPropertyForm isAgency={ctx.isAgencyAdmin} />
    </div>
  );
}
