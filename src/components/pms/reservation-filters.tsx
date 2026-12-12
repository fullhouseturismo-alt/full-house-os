// Filtros de la lista de reservas: canal y rango de llegada. Formulario GET simple: funciona sin
// JavaScript y deja la URL lista para compartir.
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { BOOKING_CHANNEL } from "@/lib/labels";

export function ReservationFilters({
  tab,
  canal,
  desde,
  hasta,
}: {
  tab?: string;
  canal: string;
  desde: string;
  hasta: string;
}) {
  const active = Boolean(canal || desde || hasta);
  return (
    <form
      action="/reservas"
      method="get"
      className="mt-5 grid grid-cols-2 items-end gap-3 rounded-xl border border-border bg-card p-3 sm:flex sm:flex-wrap"
      data-testid="reservation-filters"
    >
      {tab && <input type="hidden" name="ver" value={tab} />}
      <div className="col-span-2 space-y-1.5 sm:w-48">
        <Label htmlFor="f-canal">Canal</Label>
        <NativeSelect
          id="f-canal"
          name="canal"
          defaultValue={canal}
          className="w-full"
        >
          <NativeSelectOption value="">Todos</NativeSelectOption>
          <NativeSelectOption value="directos">Directos</NativeSelectOption>
          <NativeSelectOption value="ota">OTAs y agencias</NativeSelectOption>
          <NativeSelectOptGroup label="Uno en particular">
            {Object.entries(BOOKING_CHANNEL).map(([k, v]) => (
              <NativeSelectOption key={k} value={k}>
                {v}
              </NativeSelectOption>
            ))}
          </NativeSelectOptGroup>
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-desde">Llegada desde</Label>
        <Input id="f-desde" type="date" name="desde" defaultValue={desde} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="f-hasta">Llegada hasta</Label>
        <Input id="f-hasta" type="date" name="hasta" defaultValue={hasta} />
      </div>
      <div className="col-span-2 flex gap-2">
        <Button type="submit" variant="secondary" data-testid="filters-apply">
          Filtrar
        </Button>
        {active && (
          <Link
            href={tab ? `/reservas?ver=${tab}` : "/reservas"}
            className="inline-flex h-8 items-center px-2 text-sm underline-offset-2 hover:underline"
          >
            Sacar filtros
          </Link>
        )}
      </div>
    </form>
  );
}
