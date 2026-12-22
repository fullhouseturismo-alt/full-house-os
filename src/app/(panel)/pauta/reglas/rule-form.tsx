"use client";
// Constructor de reglas: qué mirar, contra qué comparar, en cuántos días, dónde y qué hacer. Muestra solo
// los campos que hacen falta para lo elegido.
import { useState } from "react";
import { ActionForm } from "@/components/desk/action-form";
import { Field } from "@/components/desk/parts";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  ACTIONS,
  METRICS,
  WINDOWS,
  type Action,
  type Metric,
} from "@/domain/ad-rules/rules";
import { saveRuleAction } from "./actions";

export type RuleDraft = {
  id?: string;
  name: string;
  metric: Metric;
  op: ">" | "<";
  unit: "abs" | "x_target";
  value: string;
  days: number;
  every_day: boolean;
  level: "ad" | "adset";
  campaign_id: string;
  action: Action;
  pct: string;
  max_daily: string;
  cooldown: number;
};

const LEVELS = { ad: "Cada anuncio", adset: "Cada conjunto" } as const;

export function RuleForm({
  propertyId,
  initial,
  campaigns,
}: {
  propertyId: string;
  initial: RuleDraft;
  campaigns: { id: string; name: string }[];
}) {
  const [metric, setMetric] = useState(initial.metric);
  const [unit, setUnit] = useState(initial.unit);
  const [level, setLevel] = useState(initial.level);
  const [action, setAction] = useState(initial.action);
  const m = METRICS[metric];
  const noDeposit = metric === "spend_without_deposit";
  const byTarget = unit === "x_target" && m.target !== null;

  function pickAction(a: Action) {
    setAction(a);
    // Pausar es por anuncio y el presupuesto es del conjunto.
    if (a === "pause") setLevel("ad");
    if (a === "scale_budget") setLevel("adset");
  }

  return (
    <ActionForm
      action={saveRuleAction}
      submit={initial.id ? "Guardar cambios" : "Guardar en modo prueba"}
      hidden={{ propertyId, ...(initial.id ? { id: initial.id } : {}) }}
      testId="regla"
      className="space-y-4"
      keep
    >
      <Field label="Nombre" htmlFor="name">
        <Input
          id="name"
          name="name"
          defaultValue={initial.name}
          maxLength={100}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Qué mirar" htmlFor="metric">
          <NativeSelect
            id="metric"
            name="metric"
            className="w-full"
            value={metric}
            onChange={(e) => setMetric(e.target.value as Metric)}
          >
            {Object.entries(METRICS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Cuando es" htmlFor="op">
          <NativeSelect
            key={noDeposit ? "fijo" : "libre"}
            id="op"
            name="op"
            className="w-full"
            defaultValue={noDeposit ? ">" : initial.op}
          >
            <option value=">">Más de</option>
            {!noDeposit && <option value="<">Menos de</option>}
          </NativeSelect>
        </Field>
        <Field
          label="Cuánto"
          htmlFor="value"
          hint={
            byTarget
              ? "Veces el objetivo. 2 es el doble; 0,7 es 30% menos."
              : m.kind === "money"
                ? "Importe. Ejemplo: 45.000"
                : "Número. Ejemplo: 3,5"
          }
        >
          <Input
            id="value"
            name="value"
            inputMode="decimal"
            defaultValue={initial.value}
          />
        </Field>
        <Field label="Comparado con" htmlFor="unit">
          <NativeSelect
            id="unit"
            name="unit"
            className="w-full"
            value={byTarget ? "x_target" : "abs"}
            onChange={(e) => setUnit(e.target.value as "abs" | "x_target")}
          >
            <option value="abs">Un número fijo</option>
            {m.target && <option value="x_target">El objetivo cargado</option>}
          </NativeSelect>
        </Field>
        <Field label="En los últimos" htmlFor="days">
          <NativeSelect
            id="days"
            name="days"
            className="w-full"
            defaultValue={String(initial.days)}
          >
            {WINDOWS.map((d) => (
              <option key={d} value={d}>
                {d} días
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Dónde" htmlFor="level">
          <NativeSelect
            id="level"
            name="level"
            className="w-full"
            value={level}
            onChange={(e) => setLevel(e.target.value as "ad" | "adset")}
          >
            {Object.entries(LEVELS)
              .filter(
                ([k]) =>
                  action === "alert" ||
                  k === (action === "pause" ? "ad" : "adset"),
              )
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </NativeSelect>
        </Field>
        <Field label="Campaña" htmlFor="campaign_id">
          <NativeSelect
            id="campaign_id"
            name="campaign_id"
            className="w-full"
            defaultValue={initial.campaign_id}
          >
            <option value="">Todas</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Qué hacer" htmlFor="action">
          <NativeSelect
            id="action"
            name="action"
            className="w-full"
            value={action}
            onChange={(e) => pickAction(e.target.value as Action)}
          >
            {Object.entries(ACTIONS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {action === "scale_budget" && (
          <>
            <Field
              label="Cambio en %"
              htmlFor="pct"
              hint="Entre -30 y 30. Con menos adelante, baja."
            >
              <Input
                id="pct"
                name="pct"
                type="number"
                min={-30}
                max={30}
                defaultValue={initial.pct}
              />
            </Field>
            <Field
              label="Techo por día"
              htmlFor="max_daily"
              hint="Nunca sube más que esto."
            >
              <Input
                id="max_daily"
                name="max_daily"
                inputMode="decimal"
                defaultValue={initial.max_daily}
              />
            </Field>
          </>
        )}
        <Field
          label="Esperar antes de repetir"
          htmlFor="cooldown"
          hint="Horas, por cada anuncio o conjunto."
        >
          <Input
            id="cooldown"
            name="cooldown"
            type="number"
            min={24}
            max={720}
            defaultValue={initial.cooldown}
          />
        </Field>
      </div>
      {!noDeposit && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="every_day"
            defaultChecked={initial.every_day}
            className="mt-0.5 size-4 accent-primary"
          />
          Tiene que cumplirse cada uno de esos días, no en el total
        </label>
      )}
    </ActionForm>
  );
}
