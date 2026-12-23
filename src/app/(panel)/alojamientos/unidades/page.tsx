// Unidades: qué tipos hay, cuántas de cada uno, y con qué plan y seña se reservan.
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Fold, Section } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  addUnitAction,
  saveRatePlanAction,
  saveUnitAction,
  saveUnitTypeAction,
} from "../actions";

export const metadata: Metadata = { title: "Unidades" };

type UnitType = {
  id: string;
  name: string;
  description: string | null;
  max_adults: number;
  max_children: number;
  max_occupancy: number;
  amenities: unknown;
};

export default async function UnidadesPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p || !canManage(ctx, p.orgId, p.id))
    return (
      <EmptyState
        title="Unidades"
        description="Esto lo cargan el dueño, el encargado o Full House."
      />
    );
  const db = await createClient();
  const [types, plans] = await Promise.all([
    db
      .from("unit_types")
      .select(
        "id, name, description, max_adults, max_children, max_occupancy, amenities, units(id, name, active)",
      )
      .eq("property_id", p.id)
      .order("sort_order")
      .order("name"),
    db
      .from("rate_plans")
      .select("id, name, includes, deposit_pct")
      .eq("property_id", p.id)
      .eq("active", true)
      .order("name"),
  ]);
  if (types.error || plans.error)
    throw new Error("No se pudieron leer las unidades");
  const byName = new Intl.Collator("es", { numeric: true });

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader
        title="Unidades"
        description={`Las cabañas, habitaciones o departamentos de ${p.name}.`}
        actions={
          <ButtonLink href="/alojamientos/puesta-en-marcha" variant="outline">
            Volver a la puesta en marcha
          </ButtonLink>
        }
      />

      <Section title="Tipos de unidad" testId="unit-types">
        <div className="space-y-3">
          {types.data.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Agrupá las que son iguales. Por ejemplo: 4 cabañas para 5 personas
              son un tipo con 4 unidades.
            </p>
          )}
          {types.data.map((t) => (
            <Fold
              key={t.id}
              title={`${t.name} · ${t.units.filter((u) => u.active).length} a la venta · hasta ${t.max_occupancy} personas`}
              testId={`type-${t.name}`}
            >
              <ActionForm
                keep
                action={saveUnitTypeAction}
                submit="Guardar tipo"
                hidden={{ propertyId: p.id, id: t.id }}
                testId={`type-form-${t.name}`}
              >
                <TypeFields t={t} />
              </ActionForm>
              <h3 className="mt-6 text-sm font-medium">Unidades</h3>
              <ul className="mt-2 space-y-3">
                {[...t.units]
                  .sort((a, b) => byName.compare(a.name, b.name))
                  .map((u) => (
                    <li
                      key={u.id}
                      className="rounded-lg border border-border p-3"
                    >
                      <ActionForm
                        keep
                        action={saveUnitAction}
                        submit="Guardar"
                        size="sm"
                        variant="outline"
                        hidden={{ propertyId: p.id, unitId: u.id }}
                        testId={`unit-${u.name}`}
                        className="space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-3">
                          <Input
                            name="name"
                            defaultValue={u.name}
                            aria-label={`Nombre de ${u.name}`}
                            className="max-w-56"
                          />
                          <label className="flex min-h-9 items-center gap-2 text-sm">
                            <input
                              type="checkbox"
                              name="active"
                              defaultChecked={u.active}
                              className="size-5"
                            />
                            A la venta
                          </label>
                        </div>
                      </ActionForm>
                    </li>
                  ))}
              </ul>
              <div className="mt-3">
                <ActionForm
                  action={addUnitAction}
                  submit="Sumar unidad"
                  size="sm"
                  variant="outline"
                  hidden={{ propertyId: p.id, typeId: t.id }}
                  testId={`unit-add-${t.name}`}
                >
                  <Field
                    label="Nombre de la unidad nueva"
                    htmlFor={`new-${t.id}`}
                  >
                    <Input
                      id={`new-${t.id}`}
                      name="name"
                      className="max-w-56"
                      required
                    />
                  </Field>
                </ActionForm>
              </div>
            </Fold>
          ))}
          <Fold
            title="Agregar un tipo de unidad"
            testId="type-new"
            open={types.data.length === 0}
          >
            <ActionForm
              action={saveUnitTypeAction}
              submit="Agregar"
              hidden={{ propertyId: p.id }}
              testId="type-new-form"
            >
              <TypeFields />
              <Field
                label="Cuántas hay de este tipo"
                htmlFor="new-count"
                hint="Se crean numeradas. Después les podés cambiar el nombre."
              >
                <Input
                  id="new-count"
                  name="count"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  defaultValue={1}
                  className="max-w-28"
                />
              </Field>
            </ActionForm>
          </Fold>
        </div>
      </Section>

      <Section title="Planes y seña" testId="rate-plans">
        <p className="mb-3 text-sm text-muted-foreground">
          Con qué seña se confirma una reserva y qué incluye el precio. Los
          precios por noche se cargan en Tarifas.
        </p>
        <div className="space-y-3">
          {plans.data.map((r) => (
            <Fold
              key={r.id}
              title={`${r.name} · seña del ${Number(r.deposit_pct)}%`}
              testId={`plan-${r.name}`}
            >
              <PlanForm propertyId={p.id} plan={r} />
            </Fold>
          ))}
          <Fold title="Agregar un plan" testId="plan-new">
            <PlanForm propertyId={p.id} />
          </Fold>
        </div>
      </Section>
    </div>
  );
}

function TypeFields({ t }: { t?: UnitType }) {
  const id = t?.id ?? "new";
  const number = (
    name: "max_adults" | "max_children" | "max_occupancy",
    label: string,
    min: number,
    value: number,
  ) => (
    <Field label={label} htmlFor={`${name}-${id}`}>
      <Input
        id={`${name}-${id}`}
        name={name}
        type="number"
        inputMode="numeric"
        min={min}
        max={40}
        defaultValue={value}
        required
      />
    </Field>
  );
  return (
    <div className="space-y-4">
      <Field label="Nombre del tipo" htmlFor={`name-${id}`}>
        <Input
          id={`name-${id}`}
          name="name"
          defaultValue={t?.name}
          placeholder="Cabaña para 5"
          maxLength={80}
          required
        />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {number("max_adults", "Adultos, hasta", 1, t?.max_adults ?? 2)}
        {number("max_children", "Chicos, hasta", 0, t?.max_children ?? 0)}
        {number("max_occupancy", "En total, hasta", 1, t?.max_occupancy ?? 2)}
      </div>
      <Field label="Descripción" htmlFor={`desc-${id}`}>
        <textarea
          id={`desc-${id}`}
          name="description"
          rows={2}
          maxLength={600}
          defaultValue={t?.description ?? ""}
          placeholder="Dos dormitorios, parrilla propia y vista a las sierras."
          className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm"
        />
      </Field>
      <Field
        label="Qué tiene"
        htmlFor={`amenities-${id}`}
        hint="Separado con comas."
      >
        <Input
          id={`amenities-${id}`}
          name="amenities"
          defaultValue={
            Array.isArray(t?.amenities)
              ? t.amenities.map(String).join(", ")
              : ""
          }
          placeholder="wifi, parrilla, cocina equipada"
        />
      </Field>
    </div>
  );
}

function PlanForm({
  propertyId,
  plan,
}: {
  propertyId: string;
  plan?: {
    id: string;
    name: string;
    includes: string | null;
    deposit_pct: number;
  };
}) {
  const id = plan?.id ?? "new";
  return (
    <ActionForm
      keep={!!plan}
      action={saveRatePlanAction}
      submit={plan ? "Guardar plan" : "Agregar plan"}
      hidden={{ propertyId, ...(plan ? { id: plan.id } : {}) }}
      testId={plan ? `plan-form-${plan.name}` : "plan-new-form"}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre del plan" htmlFor={`plan-name-${id}`}>
          <Input
            id={`plan-name-${id}`}
            name="name"
            defaultValue={plan?.name}
            placeholder="Con desayuno"
            required
          />
        </Field>
        <Field label="Seña para confirmar (%)" htmlFor={`plan-deposit-${id}`}>
          <Input
            id={`plan-deposit-${id}`}
            name="deposit_pct"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            defaultValue={plan ? Number(plan.deposit_pct) : 30}
            required
          />
        </Field>
      </div>
      <Field label="Qué incluye (opcional)" htmlFor={`plan-includes-${id}`}>
        <Input
          id={`plan-includes-${id}`}
          name="includes"
          defaultValue={plan?.includes ?? ""}
          placeholder="Desayuno y ropa blanca"
          maxLength={200}
        />
      </Field>
    </ActionForm>
  );
}
