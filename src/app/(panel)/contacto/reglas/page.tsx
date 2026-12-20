// Reglas del motor de contacto: topes, horario, presión, umbral de la plantilla paga, ocupación
// objetivo y valor de una reserva típica. Valores iniciales de docs/MOTOR-CONTACTO.md (HIPÓTESIS).
import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import { getPanelContext } from "@/lib/auth";
import { centsToInput } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { OnlyManagers } from "../../email/parts";
import { saveRulesAction } from "../actions";
import { CONTACT_TABS, loadPolicy } from "../data";

export const metadata: Metadata = { title: "Reglas de contacto" };

export default async function ContactRulesPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Bell />}
        title="Reglas de contacto"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const p = await loadPolicy(db, current.id);
  const editable = canManage(ctx, current.orgId, current.id);
  const n = (
    name: string,
    value: number,
    min: number,
    max: number,
    step = 1,
  ) => (
    <Input
      id={name}
      name={name}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={step}
      defaultValue={value}
      required
      disabled={!editable}
    />
  );
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Reglas de contacto"
        description="Cuánto y cuándo se le puede escribir a cada huésped para que vuelva sin sentirse perseguido."
      />
      <Tabs items={CONTACT_TABS} current="/contacto/reglas" />
      <Section title="Reglas" testId="reglas">
        <ActionForm
          action={saveRulesAction}
          submit="Guardar reglas"
          hidden={{ propertyId: current.id }}
          testId="guardar-reglas"
          keep
        >
          <fieldset disabled={!editable} className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Mensajes de venta por semana" htmlFor="weekly_cap">
                {n("weekly_cap", p.weekly_cap, 0, 7)}
              </Field>
              <Field label="Mensajes de venta por mes" htmlFor="monthly_cap">
                {n("monthly_cap", p.monthly_cap, 0, 30)}
              </Field>
              <Field
                label="WhatsApp de venta por mes"
                htmlFor="whatsapp_marketing_monthly_cap"
              >
                {n(
                  "whatsapp_marketing_monthly_cap",
                  p.whatsapp_marketing_monthly_cap,
                  0,
                  4,
                )}
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Desde (hora del huésped)" htmlFor="send_from">
                <Input
                  id="send_from"
                  name="send_from"
                  type="time"
                  defaultValue={p.send_from}
                  required
                />
              </Field>
              <Field label="Hasta" htmlFor="send_to">
                <Input
                  id="send_to"
                  name="send_to"
                  type="time"
                  defaultValue={p.send_to}
                  required
                />
              </Field>
              <p className="self-end pb-2 text-xs text-muted-foreground">
                Los domingos, nunca antes de las 11.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Presión máxima" htmlFor="pressure_threshold">
                {n("pressure_threshold", p.pressure_threshold, 1, 50, 0.5)}
              </Field>
              <Field
                label="La plantilla paga sale si vale más que (veces su costo)"
                htmlFor="ev_threshold_multiplier"
              >
                {n(
                  "ev_threshold_multiplier",
                  p.ev_threshold_multiplier,
                  1,
                  200,
                )}
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label="Ocupación objetivo, días de semana (%)"
                htmlFor="occupancy_target"
              >
                {n(
                  "occupancy_target",
                  Math.round(p.occupancy_target * 100),
                  10,
                  100,
                )}
              </Field>
              <Field
                label="Ocupación objetivo, fin de semana (%)"
                htmlFor="weekend_occupancy_target"
              >
                {n(
                  "weekend_occupancy_target",
                  Math.round(p.weekend_occupancy_target * 100),
                  10,
                  100,
                )}
              </Field>
              <Field
                label="Fechas flojas: mirar los próximos (días)"
                htmlFor="gap_horizon_days"
              >
                {n("gap_horizon_days", p.gap_horizon_days, 14, 56)}
              </Field>
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Fin de semana son las noches de viernes y sábado. Las fechas
                flojas se buscan desde dentro de una semana (antes no da el
                tiempo para que una campaña llene) hasta los días que elijas.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label={`Valor de una reserva típica (${current.currency})`}
                htmlFor="expected_margin"
              >
                <Input
                  id="expected_margin"
                  name="expected_margin"
                  inputMode="decimal"
                  placeholder="Se calcula con tus reservas"
                  defaultValue={
                    p.expected_margin_cents === null
                      ? ""
                      : centsToInput(p.expected_margin_cents)
                  }
                />
              </Field>
              <p className="text-xs text-muted-foreground sm:col-span-2 sm:self-end sm:pb-2">
                Si lo dejás vacío, el motor usa el promedio de tus reservas del
                último año. Con ese valor decide si un mensaje pago vale la
                pena.
              </p>
            </div>
          </fieldset>
        </ActionForm>
        {!editable && <OnlyManagers />}
      </Section>
      <Section title="Lo que el motor respeta siempre" testId="silencios">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>Alojado: solo mensajes de servicio.</li>
          <li>
            Con una reserva por delante: solo datos de su estadía y una oferta
            antes de llegar. Sí se sigue lo que la persona misma empezó: otra
            reserva a medias o una cotización que pidió.
          </li>
          <li>
            Queja o pulso de 3 o menos en los últimos 60 días: solo mensajes
            para recuperarlo.
          </li>
          <li>Ignoró dos WhatsApp seguidos: WhatsApp en pausa 90 días.</li>
          <li>
            No abrió 6 emails seguidos: uno por mes como mucho. A los 12, se
            deja de enviar.
          </li>
          <li>Pidió la baja de un canal: nunca más por ese canal.</li>
          <li>
            Plantilla de WhatsApp de venta: solo con su permiso, si ya escribió
            alguna vez y si vale la pena pagarla.
          </li>
        </ul>
      </Section>
    </div>
  );
}
