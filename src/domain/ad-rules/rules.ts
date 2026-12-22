// Reglas de pauta: qué se mira, contra qué se compara y qué se hace. Lógica pura: recibe los números de
// cada anuncio o conjunto y dice cuáles cumplen la regla y por qué. No toca nada.
import { z } from "zod";
import type { AdMetrics } from "@/domain/metrics/ads";

export const METRICS = {
  spend_without_deposit: {
    label: "Gasto sin ninguna seña",
    kind: "money",
    target: "deposit",
  },
  spend: { label: "Gasto", kind: "money", target: null },
  cost_per_deposit: {
    label: "Costo por seña",
    kind: "money",
    target: "deposit",
  },
  cpql: {
    label: "Costo por consulta calificada",
    kind: "money",
    target: "qualified",
  },
  cpl_cents: {
    label: "Costo por consulta (según Meta)",
    kind: "money",
    target: null,
  },
  roas: { label: "ROAS real", kind: "number", target: null },
  frequency: { label: "Frecuencia", kind: "number", target: null },
} as const;
export type Metric = keyof typeof METRICS;

export const WINDOWS = [3, 7, 14, 30] as const;
export const Condition = z.object({
  metric: z.enum(Object.keys(METRICS) as [Metric, ...Metric[]]),
  op: z.enum([">", "<"]),
  /** Centavos si es plata; veces el objetivo si `unit` es x_target. */
  value: z.number().positive().max(1e12),
  unit: z.enum(["abs", "x_target"]),
  days: z.union([z.literal(3), z.literal(7), z.literal(14), z.literal(30)]),
  /** Tiene que cumplirse en cada uno de los días, no en el total. */
  every_day: z.boolean().default(false),
});
export type Condition = z.infer<typeof Condition>;

export const Scope = z.object({
  level: z.enum(["ad", "adset"]),
  /** Id de la plataforma. Sin campaña, todas. */
  campaign_id: z.string().max(80).nullish(),
});
export type Scope = z.infer<typeof Scope>;

export const ACTIONS = {
  alert: "Solo avisar",
  pause: "Pausar el anuncio",
  scale_budget: "Cambiar el presupuesto del conjunto",
} as const;
export type Action = keyof typeof ACTIONS;

/** Un cambio más grande que este reinicia el aprendizaje de Meta y puede fundir el presupuesto. */
export const MAX_STEP_PCT = 30;
export const ScaleParams = z.object({
  pct: z
    .number()
    .int()
    .min(-MAX_STEP_PCT)
    .max(MAX_STEP_PCT)
    .refine((v) => v !== 0),
  /** Techo por día. Obligatorio para subir. */
  max_daily_cents: z.number().int().positive().nullish(),
});
export type ScaleParams = z.infer<typeof ScaleParams>;

export type Targets = {
  /** Lo máximo que el hotel quiere pagar por una seña y por una consulta calificada. */
  depositCents: number | null;
  qualifiedCents: number | null;
};
const Stored = z.object({
  deposit_cents: z.number().int().positive().nullish(),
  qualified_cents: z.number().int().positive().nullish(),
});
export function targetsFrom(settings: unknown): Targets {
  const raw =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>).ad_targets
      : null;
  const t = Stored.safeParse(raw).data;
  return {
    depositCents: t?.deposit_cents ?? null,
    qualifiedCents: t?.qualified_cents ?? null,
  };
}

/** Por qué la regla no se puede guardar así, o null. */
export function ruleProblem(r: {
  scope: Scope;
  condition: Condition;
  action: Action;
  params: ScaleParams | null;
}): string | null {
  const m = METRICS[r.condition.metric];
  if (r.condition.unit === "x_target" && !m.target)
    return `"${m.label}" no tiene un objetivo cargado: compará contra un número fijo.`;
  if (r.condition.metric === "spend_without_deposit") {
    if (r.condition.op !== ">" || r.condition.every_day)
      return "El gasto sin señas se mira en el total de los días y pasando un monto.";
  }
  if (r.action === "pause" && r.scope.level !== "ad")
    return "Pausar funciona por anuncio: elegí Cada anuncio.";
  if (r.action === "scale_budget") {
    if (r.scope.level !== "adset")
      return "El presupuesto es del conjunto: elegí Cada conjunto.";
    if (!r.params) return "Falta el porcentaje, entre -30 y 30.";
    if (r.params.pct > 0 && !r.params.max_daily_cents)
      return "Para subir el presupuesto hace falta un techo por día.";
  }
  return null;
}

/** El valor contra el que se compara, ya en centavos o en número. null: falta cargar el objetivo. */
export function limitOf(c: Condition, t: Targets): number | null {
  if (c.unit === "abs") return c.value;
  const target =
    METRICS[c.metric].target === "deposit" ? t.depositCents : t.qualifiedCents;
  return target === null ? null : Math.round(target * c.value);
}

/** El número que se mira. null: no hay dato, y entonces la regla no se cumple. */
export function valueOf(metric: Metric, m: AdMetrics): number | null {
  switch (metric) {
    case "spend_without_deposit":
      return m.deposits === 0 ? m.spendCents : null;
    case "spend":
      return m.spendCents;
    case "cost_per_deposit":
      return m.costPerDepositCents.value;
    case "cpql":
      return m.cpqlCents.value;
    case "cpl_cents":
      return m.cplCents;
    case "roas":
      return m.roas.value;
    case "frequency":
      return m.frequency.value;
  }
}

export type Reading = { matched: boolean; value: number | null };

/** `periods`: el total de la ventana, o un período por día si la regla pide todos los días. */
export function check(
  c: Condition,
  limit: number,
  periods: readonly AdMetrics[],
): Reading {
  const values = periods.map((m) => valueOf(c.metric, m));
  const ok = (v: number | null) =>
    v !== null && (c.op === ">" ? v > limit : v < limit);
  return {
    matched: values.length > 0 && values.every(ok),
    // Con varios días se muestra el más ajustado, que es el que decide.
    value: values.some((v) => v === null)
      ? null
      : c.op === ">"
        ? Math.min(...(values as number[]))
        : Math.max(...(values as number[])),
  };
}

/** Presupuesto nuevo del conjunto, o por qué no se puede cambiar. */
export function nextBudget(
  dailyCents: number | null,
  p: ScaleParams,
): { cents: number } | { blocked: string } {
  if (!dailyCents)
    return { blocked: "el presupuesto está puesto en la campaña" };
  let cents = Math.round(dailyCents * (1 + p.pct / 100));
  if (p.pct > 0) {
    const cap = p.max_daily_cents ?? 0;
    if (dailyCents >= cap) return { blocked: "ya está en el techo por día" };
    cents = Math.min(cents, cap);
  }
  return { cents };
}

export type Template = {
  key: string;
  name: string;
  why: string;
  scope: Scope;
  condition: Condition;
  action: Action;
  params: { pct: number } | null;
};
export const TEMPLATES: Template[] = [
  {
    key: "gasto-sin-sena",
    name: "Gastó 2 veces el objetivo sin ninguna seña",
    why: "Corta un anuncio que ya gastó lo que deberían costar dos señas y no trajo ninguna.",
    scope: { level: "ad" },
    condition: {
      metric: "spend_without_deposit",
      op: ">",
      value: 2,
      unit: "x_target",
      days: 14,
      every_day: false,
    },
    action: "pause",
    params: null,
  },
  {
    key: "calificada-barata",
    name: "Consulta calificada 30% debajo del objetivo, 3 días seguidos",
    why: "Le suma presupuesto de a poco al conjunto que está trayendo consultas buenas y baratas.",
    scope: { level: "adset" },
    condition: {
      metric: "cpql",
      op: "<",
      value: 0.7,
      unit: "x_target",
      days: 3,
      every_day: true,
    },
    action: "scale_budget",
    params: { pct: 20 },
  },
  {
    key: "frecuencia-alta",
    name: "La misma gente lo vio más de 3 veces en la semana",
    why: "Avisa con tiempo para preparar una pieza de reemplazo.",
    scope: { level: "ad" },
    condition: {
      metric: "frequency",
      op: ">",
      value: 3,
      unit: "abs",
      days: 7,
      every_day: false,
    },
    action: "alert",
    params: null,
  },
];

const num = (v: number) =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(v);

/** La condición en una frase, para la lista y el historial. */
export function conditionText(
  c: Condition,
  money: (cents: number) => string,
): string {
  const m = METRICS[c.metric];
  const limit =
    c.unit === "x_target"
      ? `${num(c.value)} ${c.value === 1 ? "vez" : "veces"} el objetivo`
      : m.kind === "money"
        ? money(c.value)
        : num(c.value);
  return `${m.label} ${c.op === ">" ? "más de" : "menos de"} ${limit}, ${
    c.every_day
      ? `cada uno de los últimos ${c.days} días`
      : `en los últimos ${c.days} días`
  }`;
}

/** Lo que hizo o habría hecho la regla con un anuncio o conjunto. */
export function actionText(
  action: Action,
  dry: boolean,
  d: { from?: number | null; to?: number | null; blocked?: string | null },
  money: (cents: number) => string,
): string {
  if (action === "alert") return dry ? "Habría avisado" : "Avisó";
  if (d.blocked) return `Sin cambios: ${d.blocked}`;
  if (action === "pause") return dry ? "Habría pausado" : "Lo pausó";
  const change = `${money(d.from ?? 0)} a ${money(d.to ?? 0)} por día`;
  return dry
    ? `Habría cambiado el presupuesto de ${change}`
    : `Cambió el presupuesto de ${change}`;
}
