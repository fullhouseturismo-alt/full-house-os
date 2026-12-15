// Qué pide la ficha, cuánto se guarda, horarios, normas y cierre diario. Lo cambia dueño o encargado.
import type { Metadata } from "next";
import { ActionForm } from "@/components/desk/action-form";
import { DESK_TABS, Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  REGISTRATION_FIELDS,
  type RegistrationField,
} from "@/domain/pms/reception-settings";
import { getPanelContext } from "@/lib/auth";
import { getDesk, NO_DESK, NO_MANAGE } from "@/lib/desk";
import { saveReceptionSettingsAction } from "../actions";

export const metadata: Metadata = { title: "Configuración de recepción" };

export default async function ConfiguracionPage() {
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk?.manager)
    return (
      <EmptyState
        title="Configuración"
        description={desk ? NO_MANAGE : NO_DESK}
      />
    );
  const s = desk.settings;
  const check = (name: string, on: boolean, label: string, hint: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={on}
        className="mt-1 size-4"
      />
      <span>
        {label}
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Recepción" description={desk.propertyName} />
      <Tabs items={DESK_TABS} current="/recepcion/configuracion" />
      <ActionForm
        keep
        action={saveReceptionSettingsAction}
        submit="Guardar"
        hidden={{ propertyId: desk.propertyId }}
        testId="reception-settings"
        className="mt-5 space-y-5"
      >
        <Section title="Ficha de pasajeros">
          <p className="text-sm text-muted-foreground">
            Cada municipio o provincia pide datos distintos. Nombre y apellido
            van siempre.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {(
              Object.entries(REGISTRATION_FIELDS) as [
                RegistrationField,
                string,
              ][]
            ).map(([f, label]) => (
              <Field key={f} label={label} htmlFor={`field-${f}`}>
                <NativeSelect
                  id={`field-${f}`}
                  name={`field-${f}`}
                  defaultValue={s.fields[f]}
                  className="w-full"
                >
                  <NativeSelectOption value="required">
                    Obligatorio
                  </NativeSelectOption>
                  <NativeSelectOption value="optional">
                    Opcional
                  </NativeSelectOption>
                  <NativeSelectOption value="hidden">
                    No se pide
                  </NativeSelectOption>
                </NativeSelect>
              </Field>
            ))}
          </div>
          <div className="mt-4 space-y-4">
            {check(
              "ask_photo",
              s.ask_photo,
              "Permitir foto del documento",
              "Es opcional para el huésped. Se guarda cifrada y queda registrado quién la mira.",
            )}
            <Field
              label="Meses que se guarda la ficha"
              htmlFor="retention_months"
              hint="Después se borra sola. Confirmá el plazo legal de tu localidad con tu contador o abogado."
            >
              <Input
                id="retention_months"
                name="retention_months"
                type="number"
                min={1}
                max={120}
                defaultValue={s.retention_months}
                className="max-w-32"
              />
            </Field>
          </div>
        </Section>
        <Section title="Llegada y salida">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Check-in desde" htmlFor="check_in_time">
              <Input
                id="check_in_time"
                name="check_in_time"
                type="time"
                required
                defaultValue={s.check_in_time}
              />
            </Field>
            <Field label="Check-out hasta" htmlFor="check_out_time">
              <Input
                id="check_out_time"
                name="check_out_time"
                type="time"
                required
                defaultValue={s.check_out_time}
              />
            </Field>
          </div>
          <div className="mt-3">
            <Field
              label="Normas del alojamiento"
              htmlFor="house_rules"
              hint="El huésped las acepta en el check-in online."
            >
              <textarea
                id="house_rules"
                name="house_rules"
                rows={6}
                maxLength={4000}
                defaultValue={s.house_rules}
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm"
              />
            </Field>
          </div>
        </Section>
        <Section title="Cierre diario">
          <div className="space-y-3">
            {check(
              "daily_close",
              s.daily_close,
              "Cerrar el día solo a las 3:00",
              "Carga la noche en cada cuenta y arma el reporte.",
            )}
            {check(
              "auto_no_show",
              s.auto_no_show,
              "Marcar solo a quien no vino",
              "Libera las noches que quedan. La seña queda retenida y no se cobra nada más. Funciona si en la última semana hicieron algún check-in en el sistema.",
            )}
          </div>
        </Section>
      </ActionForm>
    </div>
  );
}
