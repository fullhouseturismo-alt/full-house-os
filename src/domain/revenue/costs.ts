// Costos de un mes: los cargados para ese mes y los que se repiten desde un mes anterior (los sueldos o
// la luz no hace falta cargarlos de nuevo). Misma regla que la vista analytics.v_costs_monthly.
export const COST_CATEGORIES = {
  payroll: "Sueldos",
  services: "Servicios contratados",
  fixed: "Fijo (luz, gas, alquiler)",
  marketing: "Marketing",
  variable: "Variable (sube con cada noche vendida)",
  other: "Otro",
} as const;
export type CostCategory = keyof typeof COST_CATEGORIES;

export type CostRow = {
  id: string;
  category: string;
  name: string;
  amount_cents: number;
  currency: string;
  period_month: string;
  recurring: boolean;
};

export type MonthCost = CostRow & {
  /** Viene de un mes anterior: el importe es el último cargado. */
  repeated: boolean;
};

export function costsOfMonth(
  rows: readonly CostRow[],
  month: string,
): MonthCost[] {
  const start = `${month}-01`;
  const out: MonthCost[] = [];
  const groups = Map.groupBy(
    rows,
    (r) => `${r.category}|${r.name}|${r.currency}`,
  );
  for (const list of groups.values()) {
    const own = list.filter((r) => r.period_month === start);
    if (own.length) {
      out.push(...own.map((r) => ({ ...r, repeated: false })));
      continue;
    }
    const last = list
      .filter((r) => r.period_month < start)
      .sort((a, b) => b.period_month.localeCompare(a.period_month))[0];
    if (last?.recurring) out.push({ ...last, repeated: true });
  }
  return out.sort((a, b) => b.amount_cents - a.amount_cents);
}
