import type { Metadata } from "next";
import { BedDouble } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { ReservationForm } from "@/components/pms/reservation-form";
import { isIsoDate } from "@/domain/pms/calendar";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { loadCatalog } from "../catalog";

export const metadata: Metadata = { title: "Nueva reserva" };

export default async function NuevaReservaPage({
  searchParams,
}: PageProps<"/reservas/nueva">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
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
  const llegada = textParam(sp.llegada);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Nueva reserva"
        description="Para reservas por teléfono, en el mostrador o de una OTA que tengas que cargar a mano."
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
          action={<ButtonLink href="/alojamientos">Ir a Alojamientos</ButtonLink>}
        />
      ) : (
        <ReservationForm
          propertyId={ctx.current.id}
          currency={ctx.current.currency}
          unitTypes={unitTypes}
          ratePlans={ratePlans}
          today={toLocalDateString(new Date())}
          initial={{
            checkIn: isIsoDate(llegada) ? llegada : undefined,
            unitTypeId: textParam(sp.tipo) || undefined,
            unitId: textParam(sp.unidad) || undefined,
          }}
        />
      )}
    </div>
  );
}
