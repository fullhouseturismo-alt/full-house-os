// Lo que ve el huésped en el conserje: wifi, horarios, cómo llegar, recomendados y qué puede pedir.
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  conciergeSettings,
  MAX_PLACES,
  requestOptions,
} from "@/domain/concierge/settings";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { saveConciergeAction } from "./actions";
import { CONCIERGE_TABS } from "./tabs";

export const metadata: Metadata = { title: "Conserje y ofertas" };

const AREA =
  "w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm";

export default async function ConserjePage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p)
    return (
      <EmptyState
        title="Conserje y ofertas"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const { data } = await db
    .from("properties")
    .select("settings")
    .eq("id", p.id)
    .maybeSingle();
  const c = conciergeSettings(data?.settings);
  const editable = canManage(ctx, p.orgId, p.id);
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Conserje y ofertas"
        description="El huésped escanea el QR de su unidad y tiene todo en el celular: información, pedidos y chat con recepción."
      />
      <Tabs items={CONCIERGE_TABS} current="/conserje" />
      {!editable && (
        <p className="mt-5 text-sm text-muted-foreground">
          Esto lo cambia el dueño o el encargado.
        </p>
      )}
      <fieldset disabled={!editable} className="min-w-0">
        <ActionForm
          keep
          action={saveConciergeAction}
          submit="Guardar"
          hidden={{ propertyId: p.id }}
          testId="concierge-settings"
          className="mt-5 space-y-5"
        >
          <Section title="Información útil">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre del wifi" htmlFor="wifi_name">
                <Input
                  id="wifi_name"
                  name="wifi_name"
                  maxLength={80}
                  defaultValue={c.wifi_name}
                />
              </Field>
              <Field
                label="Clave del wifi"
                htmlFor="wifi_password"
                hint="Solo la ve quien tiene una reserva."
              >
                <Input
                  id="wifi_password"
                  name="wifi_password"
                  maxLength={80}
                  defaultValue={c.wifi_password}
                  autoComplete="off"
                />
              </Field>
              <div className="sm:col-span-2">
                <Field
                  label="Horarios"
                  htmlFor="hours"
                  hint="Uno por renglón. Ejemplo: Desayuno de 8 a 10.30."
                >
                  <textarea
                    id="hours"
                    name="hours"
                    rows={3}
                    maxLength={1000}
                    defaultValue={c.hours}
                    className={AREA}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Cómo llegar" htmlFor="directions">
                  <textarea
                    id="directions"
                    name="directions"
                    rows={3}
                    maxLength={1000}
                    defaultValue={c.directions}
                    className={AREA}
                  />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field
                  label="Link del mapa"
                  htmlFor="map_url"
                  hint="En Google Maps: Compartir, Copiar vínculo."
                >
                  <Input
                    id="map_url"
                    name="map_url"
                    type="url"
                    maxLength={500}
                    defaultValue={c.map_url}
                    placeholder="https://"
                  />
                </Field>
              </div>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">
              Los horarios de entrada y salida y las normas se cambian en{" "}
              <Link href="/recepcion/configuracion" className="underline">
                Recepción, Configuración
              </Link>
              . El logo y el color, en{" "}
              <Link href="/motor-reservas" className="underline">
                Reservas web
              </Link>
              .
            </p>
          </Section>
          <Section title="Qué puede pedir">
            <p className="text-sm text-muted-foreground">
              Cada pedido es una tarea en Limpieza y mantenimiento. Si pasa el
              tiempo y nadie la cerró, se le avisa al encargado.
            </p>
            <ul className="mt-3 divide-y divide-border">
              {requestOptions(c).map((o) => (
                <li
                  key={o.key}
                  className="flex flex-wrap items-center justify-between gap-3 py-2"
                >
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name={`on-${o.key}`}
                      defaultChecked={o.on}
                      disabled={o.key === "otro"}
                      className="size-4"
                    />
                    {o.label}
                  </label>
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Input
                      name={`min-${o.key}`}
                      type="number"
                      min={5}
                      max={1440}
                      required
                      defaultValue={o.minutes}
                      aria-label={`Minutos para ${o.label}`}
                      className="w-20"
                    />
                    minutos
                  </label>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Recomendados de la zona">
            <ul className="space-y-4">
              {Array.from({ length: MAX_PLACES }, (_, i) => {
                const x = c.places[i];
                return (
                  <li
                    key={i}
                    className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2"
                  >
                    <Input
                      name={`place-name-${i}`}
                      aria-label={`Recomendado ${i + 1}`}
                      placeholder="Nombre del lugar"
                      maxLength={80}
                      defaultValue={x?.name}
                    />
                    <Input
                      name={`place-url-${i}`}
                      aria-label={`Link ${i + 1}`}
                      placeholder="Link (opcional)"
                      type="url"
                      maxLength={500}
                      defaultValue={x?.url}
                    />
                    <Input
                      name={`place-note-${i}`}
                      aria-label={`Detalle ${i + 1}`}
                      placeholder="Por qué ir, a cuánto queda"
                      maxLength={200}
                      defaultValue={x?.note}
                    />
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        name={`place-kids-${i}`}
                        defaultChecked={x?.kids}
                        className="size-4"
                      />
                      Ideal para chicos
                    </label>
                  </li>
                );
              })}
            </ul>
          </Section>
        </ActionForm>
      </fieldset>
    </div>
  );
}
