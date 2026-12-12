import type { Metadata } from "next";
import { BedDouble } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { GroupForm } from "@/components/pms/group-form";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { loadCatalog } from "../catalog";

export const metadata: Metadata = { title: "Reserva de grupo" };

export default async function GrupoPage() {
  const ctx = await getPanelContext();
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<BedDouble />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const { unitTypes, ratePlans } = await loadCatalog(ctx.current.id);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Reserva de grupo"
        description="Varias unidades, mismas fechas y un solo contacto. Cada unidad queda como una reserva del grupo."
        actions={
          <ButtonLink href="/reservas" variant="outline">
            Volver a reservas
          </ButtonLink>
        }
      />
      {unitTypes.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<BedDouble />}
          title="Faltan las unidades"
          description="Cargá los tipos de unidad y las unidades en Alojamientos antes de crear reservas."
        />
      ) : (
        <GroupForm
          propertyId={ctx.current.id}
          currency={ctx.current.currency}
          unitTypes={unitTypes}
          ratePlans={ratePlans}
          today={toLocalDateString(new Date())}
        />
      )}
    </div>
  );
}
