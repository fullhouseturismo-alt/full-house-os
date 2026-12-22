// Costos del mes, comisión real de cada portal y topes de gasto. Con esto se calcula cuánto deja cada
// noche, la ocupación de equilibrio y lo que deja cada canal.
import type { Metadata } from "next";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Fold, Section, Tabs } from "@/components/desk/parts";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  cash,
  DemoNote,
  MonthNav,
  NoFinance,
  PickProperty,
  REVENUE_TABS,
} from "@/components/revenue/parts";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { OTA_CHANNELS } from "@/domain/channels/health-view";
import {
  COST_CATEGORIES,
  costsOfMonth,
  type CostCategory,
} from "@/domain/revenue/costs";
import { monthName, monthOf } from "@/domain/revenue/panel";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { BOOKING_CHANNEL } from "@/lib/labels";
import { centsToInput } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";
import {
  removeCostAction,
  saveBudgetsAction,
  saveCommissionsAction,
  saveCostAction,
} from "../actions";

export const metadata: Metadata = { title: "Costos y comisiones" };

const TITLE = "Costos y comisiones";
const category = (c: string) => COST_CATEGORIES[c as CostCategory] ?? c;
const pctText = (v: number) => String(v).replace(".", ",");

export default async function CostsPage({
  searchParams,
}: PageProps<"/revenue/costos">) {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title={TITLE} />;
  if (!(await canSeeFinance(ctx, p))) return <NoFinance title={TITLE} />;
  const today = toLocalDateString(new Date());
  const month = monthOf(textParam((await searchParams).mes), today);
  const db = await createClient();
  const [costs, commissions, budgets] = await Promise.all([
    fetchAllPages((a, b) =>
      db
        .from("costs")
        .select(
          "id, category, name, amount_cents, currency, period_month, recurring",
        )
        .eq("property_id", p.id)
        .lte("period_month", month.from)
        .order("period_month", { ascending: false })
        .order("id")
        .range(a, b),
    ),
    db
      .from("channel_commissions")
      .select("channel, pct, valid_from")
      .eq("property_id", p.id)
      .order("valid_from", { ascending: false })
      .limit(200),
    db
      .from("budgets")
      .select("kind, monthly_limit_cents")
      .eq("property_id", p.id)
      .limit(10),
  ]);
  const list = costsOfMonth(costs.data ?? [], month.key);
  const total = (kind: "fixed" | "variable", currency: string) =>
    list
      .filter(
        (c) =>
          c.currency === currency &&
          (c.category === "variable") === (kind === "variable"),
      )
      .reduce((t, c) => t + c.amount_cents, 0);
  const currency = p.currency === "USD" ? "USD" : "ARS";
  const own = { propertyId: p.id, month: month.key };
  const current = (channel: string | null) =>
    (commissions.data ?? []).find(
      (c) => c.channel === channel && c.valid_from <= today,
    );
  const next = (commissions.data ?? []).filter((c) => c.valid_from > today);
  const budget = (kind: string) => budgets.data?.find((b) => b.kind === kind);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={TITLE}
        description="Con esto sabés cuánto te deja cada noche y cada canal."
        actions={<MonthNav path="/revenue/costos" month={month.key} />}
      />
      <Tabs items={REVENUE_TABS} current="/revenue/costos" />
      {p.isDemo && <DemoNote />}

      <Section
        title={`Costos de ${monthName(month.key)}`}
        testId="costos"
        aside={
          <p className="text-sm tabular-nums" data-testid="costos-total">
            Fijos {cash(total("fixed", currency), currency)}, variables{" "}
            {cash(total("variable", currency), currency)}
          </p>
        }
      >
        {list.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="sin-costos">
            Todavía no hay costos para este mes. Empezá por los más grandes:
            sueldos, luz, gas, lavandería.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {list.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"
                data-testid="costo"
              >
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {category(c.category)}
                    {c.repeated
                      ? `. Se repite desde ${monthName(c.period_month.slice(0, 7))}`
                      : c.recurring
                        ? ". Todos los meses"
                        : ". Solo este mes"}
                  </p>
                </div>
                <p className="font-medium tabular-nums">
                  {cash(c.amount_cents, c.currency === "USD" ? "USD" : "ARS")}
                </p>
                <ActionForm
                  action={removeCostAction}
                  submit={c.repeated ? "Ya no va más" : "Borrar"}
                  confirm={
                    c.repeated
                      ? "¿Dejar de repetirlo desde este mes?"
                      : "¿Borrar este costo?"
                  }
                  hidden={{
                    propertyId: p.id,
                    id: c.id,
                    repeated: c.repeated ? "1" : "0",
                  }}
                  variant="ghost"
                  size="sm"
                />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4">
          <Fold
            title="Cargar o corregir un costo"
            testId="nuevo-costo"
            open={list.length === 0}
          >
            <ActionForm
              action={saveCostAction}
              submit="Guardar costo"
              hidden={own}
              testId="form-costo"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Nombre" htmlFor="name">
                  <Input
                    id="name"
                    name="name"
                    placeholder="Luz"
                    required
                    maxLength={80}
                  />
                </Field>
                <Field label="Importe del mes" htmlFor="amount">
                  <Input
                    id="amount"
                    name="amount"
                    inputMode="decimal"
                    placeholder="380.000"
                    required
                  />
                </Field>
                <Field label="De qué tipo es" htmlFor="category">
                  <NativeSelect
                    id="category"
                    name="category"
                    defaultValue="fixed"
                    className="w-full"
                  >
                    {Object.entries(COST_CATEGORIES).map(([k, label]) => (
                      <NativeSelectOption key={k} value={k}>
                        {label}
                      </NativeSelectOption>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  name="recurring"
                  defaultChecked
                  className="mt-0.5 size-4 accent-primary"
                />
                Se repite todos los meses
              </label>
              <p className="text-xs text-muted-foreground">
                Para cambiar un importe, cargalo de nuevo con el mismo nombre y
                tipo: vale desde {monthName(month.key)}. Las comisiones no van
                acá: se descuentan solas. La pauta sí, como Marketing.
              </p>
            </ActionForm>
          </Fold>
        </div>
      </Section>

      <Section title="Comisión de cada portal" testId="comisiones">
        <p className="text-sm text-muted-foreground">
          La de tu contrato. Hasta que la cargues, los números de ese portal
          salen como estimación.
        </p>
        <ActionForm
          action={saveCommissionsAction}
          submit="Guardar comisiones"
          hidden={{ propertyId: p.id }}
          keep
          testId="form-comisiones"
          className="mt-4 space-y-4"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {OTA_CHANNELS.map((c) => {
              const v = current(c);
              return (
                <Field
                  key={c}
                  label={`${BOOKING_CHANNEL[c]} (%)`}
                  htmlFor={`pct_${c}`}
                >
                  <Input
                    id={`pct_${c}`}
                    name={`pct_${c}`}
                    inputMode="decimal"
                    placeholder="Sin cargar"
                    defaultValue={v ? pctText(Number(v.pct)) : ""}
                  />
                </Field>
              );
            })}
            <Field
              label="De referencia (%)"
              htmlFor="pct_reference"
              hint="Para calcular lo que ahorrás con cada reserva directa. Sin cargar, 15%."
            >
              <Input
                id="pct_reference"
                name="pct_reference"
                inputMode="decimal"
                placeholder="15"
                defaultValue={
                  current(null) ? pctText(Number(current(null)!.pct)) : ""
                }
              />
            </Field>
          </div>
          <Field
            label="Vale para reservas hechas desde (opcional)"
            htmlFor="valid_from"
            hint="Vacío: para todas. Usalo si te cambiaron la comisión y las reservas viejas siguen con la anterior."
          >
            <Input
              id="valid_from"
              name="valid_from"
              type="date"
              className="max-w-48"
            />
          </Field>
        </ActionForm>
        {next.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            Cambios que vienen:{" "}
            {next
              .map(
                (c) =>
                  `${c.channel ? BOOKING_CHANNEL[c.channel] : "Referencia"} ${pctText(Number(c.pct))}% desde el ${c.valid_from.split("-").reverse().join("/")}`,
              )
              .join(", ")}
            .
          </p>
        )}
      </Section>

      <Section title="Topes de gasto por mes" testId="topes">
        <p className="text-sm text-muted-foreground">
          Al 80% te avisamos. Al llegar al tope, la inteligencia artificial deja
          de contestar y las consultas quedan para una persona.
        </p>
        <ActionForm
          action={saveBudgetsAction}
          submit="Guardar topes"
          hidden={{ propertyId: p.id }}
          keep
          testId="form-topes"
          className="mt-4 space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ["ai", "Inteligencia artificial"],
              ["whatsapp", "WhatsApp"],
            ].map(([kind, label]) => (
              <Field
                key={kind}
                label={`${label} (${currency === "USD" ? "dólares" : "pesos"})`}
                htmlFor={`tope_${kind}`}
              >
                <Input
                  id={`tope_${kind}`}
                  name={kind}
                  inputMode="decimal"
                  placeholder="Sin tope"
                  defaultValue={
                    budget(kind!)
                      ? centsToInput(Number(budget(kind!)!.monthly_limit_cents))
                      : ""
                  }
                />
              </Field>
            ))}
          </div>
        </ActionForm>
      </Section>
    </div>
  );
}
