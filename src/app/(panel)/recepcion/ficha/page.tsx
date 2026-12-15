// Ficha de pasajeros por fecha de llegada, con exportación a Excel y PDF.
import type { Metadata } from "next";
import Link from "next/link";
import { DESK_TABS, Field, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addDays } from "@/domain/booking/stay";
import { listRegistrations } from "@/domain/pms/registration-list";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { getDesk, NO_DESK } from "@/lib/desk";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Ficha de pasajeros" };
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const day = (d: string) => (d ? formatDate(`${d}T12:00:00Z`) : "");

export default async function FichaPage({
  searchParams,
}: PageProps<"/recepcion/ficha">) {
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk)
    return <EmptyState title="Ficha de pasajeros" description={NO_DESK} />;
  const sp = await searchParams;
  const from = ISO.test(textParam(sp.desde))
    ? textParam(sp.desde)
    : addDays(desk.today, -7);
  const to = ISO.test(textParam(sp.hasta)) ? textParam(sp.hasta) : desk.today;
  const supabase = await createClient();
  const rows = await listRegistrations(supabase, desk.propertyId, from, to);
  const { data: canSee } = await supabase.rpc("can_view_guest_docs", {
    p_org: desk.orgId,
    p_property: desk.propertyId,
  });
  const exportUrl = (f: string) =>
    `/recepcion/ficha/exportar?formato=${f}&desde=${from}&hasta=${to}`;
  const link =
    "inline-flex h-8 items-center rounded-lg border border-border px-3 text-sm hover:bg-muted";
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Recepción"
        description="Pasajeros registrados según la fecha de llegada."
      />
      <Tabs items={DESK_TABS} current="/recepcion/ficha" />
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
        <form className="flex flex-wrap items-end gap-3">
          <Field label="Desde" htmlFor="desde">
            <Input id="desde" name="desde" type="date" defaultValue={from} />
          </Field>
          <Field label="Hasta" htmlFor="hasta">
            <Input id="hasta" name="hasta" type="date" defaultValue={to} />
          </Field>
          <Button type="submit" variant="outline">
            Ver
          </Button>
        </form>
        {rows.length > 0 && (
          <div className="flex gap-2">
            <a
              className={link}
              href={exportUrl("xlsx")}
              data-testid="export-xlsx"
            >
              Excel
            </a>
            <a
              className={link}
              href={exportUrl("pdf")}
              data-testid="export-pdf"
            >
              PDF
            </a>
          </div>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {canSee
          ? "Los archivos incluyen los números de documento. Cada descarga queda registrada con tu usuario."
          : "Los números de documento los ve solo el personal del alojamiento: los archivos salen sin ese dato."}
      </p>
      {rows.length === 0 ? (
        <EmptyState
          className="mt-6"
          title="Sin fichas en esas fechas"
          description="Se completan en el check-in online o en el mostrador."
        />
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-card">
          <table
            className="w-full min-w-[44rem] text-sm"
            data-testid="registrations"
          >
            <thead className="border-b border-border text-left text-xs text-muted-foreground">
              <tr>
                {[
                  "Pasajero",
                  "Unidad",
                  "Llegada",
                  "Salida",
                  "Nacionalidad",
                  "Nacimiento",
                  "Cargada",
                ].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2">
                    <Link
                      href={`/recepcion/${r.reservationId}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {r.lastName}, {r.firstName}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{r.unit}</td>
                  <td className="px-3 py-2 tabular-nums">{day(r.checkIn)}</td>
                  <td className="px-3 py-2 tabular-nums">{day(r.checkOut)}</td>
                  <td className="px-3 py-2">{r.nationality}</td>
                  <td className="px-3 py-2 tabular-nums">{day(r.birthDate)}</td>
                  <td className="px-3 py-2">
                    {r.online ? "Online" : "Mostrador"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
