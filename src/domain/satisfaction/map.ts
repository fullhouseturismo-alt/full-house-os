// Mapa de satisfacción: arma las filas del mapa, el recorrido del huésped, lo que hay que resolver
// primero y lo más valorado a partir del resumen de la base. Promedios de −2 a 2, siempre con la
// cantidad de menciones; con pocas menciones se muestra pero no se concluye nada.
import { z } from "zod";
import { ASPECTS, STAGES, type Stage } from "./aspects";

/** Menos menciones que esto es una anécdota, no una tendencia. */
export const MIN_MENTIONS = 3;
/** Con menos respuestas el NPS salta mucho: se avisa. */
export const MIN_NPS = 10;

const Cell = z.object({
  aspect: z.string(),
  n: z.number(),
  total: z.number(),
  negative: z.number(),
});
export const SatisfactionData = z.object({
  nps: z.array(
    z.object({
      month: z.string(),
      n: z.number(),
      promoters: z.number(),
      detractors: z.number(),
    }),
  ),
  pulse: z.array(
    z.object({
      month: z.string(),
      n: z.number(),
      total: z.number(),
      low: z.number(),
    }),
  ),
  months: z.array(Cell.extend({ month: z.string() })),
  units: z.array(Cell.extend({ unit_id: z.string(), unit: z.string() })),
  segments: z.array(Cell.extend({ segment: z.string(), positive: z.number() })),
  stages: z.array(Cell.extend({ stage: z.enum(STAGES), positive: z.number() })),
});
export type SatisfactionData = z.infer<typeof SatisfactionData>;

export type Score = { n: number; avg: number; negative: number };
type Raw = { n: number; total: number; negative: number };

const sum = (rows: Raw[]): Score | null => {
  const n = rows.reduce((a, r) => a + r.n, 0);
  if (!n) return null;
  return {
    n,
    avg: rows.reduce((a, r) => a + r.total, 0) / n,
    negative: rows.reduce((a, r) => a + r.negative, 0),
  };
};

export type Grid = {
  columns: { key: string; label: string }[];
  rows: { aspect: string; total: Score; cells: (Score | null)[] }[];
};

/** Tabla tema por columna (mes, unidad o tipo de viaje). Arriba lo más mencionado. */
export function buildGrid<T extends Raw & { aspect: string }>(
  rows: T[],
  columns: { key: string; label: string }[],
  keyOf: (r: T) => string,
): Grid {
  return {
    columns,
    rows: ASPECTS.flatMap((aspect) => {
      const own = rows.filter((r) => r.aspect === aspect);
      const total = sum(own);
      if (!total) return [];
      return [
        {
          aspect,
          total,
          cells: columns.map((c) => sum(own.filter((r) => keyOf(r) === c.key))),
        },
      ];
    }).sort((a, b) => b.total.n - a.total.n),
  };
}

export function npsOf(
  rows: { n: number; promoters: number; detractors: number }[],
): { value: number; n: number } | null {
  const n = rows.reduce((a, r) => a + r.n, 0);
  if (!n) return null;
  const p = rows.reduce((a, r) => a + r.promoters, 0);
  const d = rows.reduce((a, r) => a + r.detractors, 0);
  return { value: Math.round(((p - d) / n) * 100), n };
}

export function pulseOf(
  rows: { n: number; total: number; low: number }[],
): { avg: number; n: number; low: number } | null {
  const n = rows.reduce((a, r) => a + r.n, 0);
  if (!n) return null;
  return {
    n,
    avg: rows.reduce((a, r) => a + r.total, 0) / n,
    low: rows.reduce((a, r) => a + r.low, 0),
  };
}

export type StageRow = {
  stage: Stage;
  positive: number;
  negative: number;
  adds: string | null;
  subtracts: string | null;
};

/** Recorrido del huésped: en cada momento, qué tema suma más y cuál resta más. */
export function buildStages(rows: SatisfactionData["stages"]): StageRow[] {
  return STAGES.map((stage) => {
    const own = rows.filter((r) => r.stage === stage);
    const best = (k: "positive" | "negative") =>
      own.filter((r) => r[k] > 0).sort((a, b) => b[k] - a[k])[0]?.aspect ??
      null;
    return {
      stage,
      positive: own.reduce((a, r) => a + r.positive, 0),
      negative: own.reduce((a, r) => a + r.negative, 0),
      adds: best("positive"),
      subtracts: best("negative"),
    };
  });
}

export type Problem = {
  aspect: string;
  negative: number;
  n: number;
  /** Unidades donde se concentra (hasta 3), con cuántas quejas cada una. */
  units: { name: string; negative: number }[];
};

/** Qué conviene resolver primero: los temas con más quejas, y en qué unidades se repiten. */
export function topProblems(d: SatisfactionData, limit = 3): Problem[] {
  return ASPECTS.map((aspect) => {
    const own = sum(d.months.filter((r) => r.aspect === aspect));
    return {
      aspect,
      negative: own?.negative ?? 0,
      n: own?.n ?? 0,
      units: d.units
        .filter((u) => u.aspect === aspect && u.negative >= 2)
        .sort((a, b) => b.negative - a.negative)
        .slice(0, 3)
        .map((u) => ({ name: u.unit, negative: u.negative })),
    };
  })
    .filter((p) => p.negative >= MIN_MENTIONS)
    .sort((a, b) => b.negative - a.negative)
    .slice(0, limit);
}

export type Valued = { aspect: string; positive: number; n: number };

/**
 * Lo más valorado por tipo de viaje: temas con más elogios y promedio a favor. Lo usan las personas
 * (día 17) y los briefs de anuncios (día 18).
 */
export function mostValued(
  rows: SatisfactionData["segments"],
  limit = 3,
): { segment: string; top: Valued[] }[] {
  const segments = [...new Set(rows.map((r) => r.segment))];
  return segments
    .map((segment) => ({
      segment,
      top: rows
        .filter(
          (r) =>
            r.segment === segment && r.positive >= MIN_MENTIONS && r.total > 0,
        )
        .sort(
          (a, b) => b.positive - a.positive || b.total / b.n - a.total / a.n,
        )
        .slice(0, limit)
        .map(({ aspect, positive, n }) => ({ aspect, positive, n })),
    }))
    .filter((s) => s.top.length > 0);
}

/** Tono de una celda: de −2 (resta) a 2 (suma) en cinco pasos. */
export function tone(avg: number): -2 | -1 | 0 | 1 | 2 {
  if (avg <= -1) return -2;
  if (avg < -0.25) return -1;
  if (avg <= 0.25) return 0;
  return avg < 1 ? 1 : 2;
}

/** Los últimos `count` meses hasta `last` (YYYY-MM), en orden. */
export function monthsBack(last: string, count: number): string[] {
  const [y, m] = last.split("-").map(Number) as [number, number];
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}
