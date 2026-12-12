import type { Metadata } from "next";
import { FileSpreadsheet } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Importer } from "@/components/pms/importer";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Importar reservas" };

export default async function ImportarPage() {
  const ctx = await getPanelContext();
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<FileSpreadsheet />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const supabase = await createClient();
  const [types, units] = await Promise.all([
    supabase
      .from("unit_types")
      .select("id, name")
      .eq("property_id", ctx.current.id)
      .order("sort_order"),
    supabase
      .from("units")
      .select("id, name, code, unit_type_id")
      .eq("property_id", ctx.current.id)
      .eq("active", true)
      .order("name"),
  ]);
  const catalog = {
    unitTypes: types.data ?? [],
    units: (units.data ?? []).map((u) => ({
      id: u.id,
      name: u.name,
      code: u.code,
      unitTypeId: u.unit_type_id,
    })),
  };
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Importar reservas"
        description="Para pasar al sistema lo que ya tenés vendido. Cada reserva pasa por el mismo control que impide vender dos veces la misma noche."
        actions={
          <ButtonLink href="/reservas" variant="outline">
            Volver a reservas
          </ButtonLink>
        }
      />
      {catalog.units.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<FileSpreadsheet />}
          title="Faltan las unidades"
          description="Cargá las unidades en Alojamientos antes de importar reservas: cada fila tiene que caer en una unidad o un tipo."
          action={<ButtonLink href="/alojamientos">Ir a Alojamientos</ButtonLink>}
        />
      ) : (
        <>
          <details className="mt-4 rounded-xl border border-border bg-card p-4 text-sm">
            <summary className="cursor-pointer font-medium">
              Cómo se tienen que llamar las unidades
            </summary>
            <p className="mt-2 text-muted-foreground">
              En la columna de unidad poné el nombre de la unidad o el del tipo,
              igual que acá:
            </p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {[...catalog.unitTypes.map((t) => t.name), ...catalog.units.map((u) => u.name)].map(
                (n, i) => (
                  <li key={`${i}-${n}`} className="rounded-md bg-muted px-2 py-0.5">
                    {n}
                  </li>
                ),
              )}
            </ul>
          </details>
          <Importer
            propertyId={ctx.current.id}
            catalog={catalog}
            today={toLocalDateString(new Date())}
            currency={ctx.current.currency}
          />
        </>
      )}
    </div>
  );
}
