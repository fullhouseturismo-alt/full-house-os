// Mapa de calor en una tabla: temas por mes, por unidad o por tipo de viaje. El número está siempre a
// la vista; el color solo ayuda a encontrar lo que resta (rojo) y lo que suma (azul).
import { dec } from "@/components/ads/parts";
import { aspectLabel } from "@/domain/satisfaction/aspects";
import { tone, type Grid, type Score } from "@/domain/satisfaction/map";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  "-2": "bg-[color-mix(in_oklab,#ec4647_42%,var(--card))]",
  "-1": "bg-[color-mix(in_oklab,#ec4647_18%,var(--card))]",
  "0": "bg-muted",
  "1": "bg-[color-mix(in_oklab,#257de0_18%,var(--card))]",
  "2": "bg-[color-mix(in_oklab,#257de0_40%,var(--card))]",
};
export const signed = (v: number) => {
  const t = dec(v, 1);
  if (/^[-−]?0,0$/.test(t)) return "0,0";
  return v > 0 ? `+${t}` : t;
};
const mentions = (n: number) => `${n} ${n === 1 ? "mención" : "menciones"}`;

function Cell({ score, title }: { score: Score | null; title: string }) {
  if (!score)
    return (
      <td className="p-0.5">
        <span className="flex h-11 items-center justify-center text-xs text-muted-foreground">
          <span aria-hidden>·</span>
          <span className="sr-only">Sin menciones</span>
        </span>
      </td>
    );
  const t = tone(score.avg);
  return (
    <td className="p-0.5">
      <span
        title={`${title}: ${signed(score.avg)}, ${mentions(score.n)}, ${score.negative} en contra`}
        data-tone={t}
        className={cn(
          "flex h-11 min-w-14 flex-col items-center justify-center rounded text-sm tabular-nums hover:outline hover:outline-foreground/40",
          TONE[String(t)],
        )}
      >
        <span className="leading-tight font-medium">{signed(score.avg)}</span>
        <span className="text-[11px] leading-tight">
          {score.n}
          <span className="sr-only"> menciones</span>
        </span>
      </span>
    </td>
  );
}

export function HeatGrid({
  grid,
  testId,
  caption,
}: {
  grid: Grid;
  testId: string;
  caption: string;
}) {
  return (
    <div className="relative overflow-x-auto">
      <table
        className="w-full border-separate border-spacing-0"
        data-testid={testId}
      >
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th
              scope="col"
              className="sticky left-0 z-10 bg-card py-1 pr-2 text-left font-normal"
            >
              Tema
            </th>
            {grid.columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className="px-1 py-1 text-center font-normal whitespace-nowrap"
              >
                {c.label}
              </th>
            ))}
            <th scope="col" className="px-1 py-1 text-center font-medium">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((r) => (
            <tr key={r.aspect} data-aspect={r.aspect}>
              <th
                scope="row"
                className="sticky left-0 z-10 max-w-28 bg-card py-0.5 pr-2 text-left text-sm font-normal sm:max-w-none"
              >
                {aspectLabel(r.aspect)}
              </th>
              {r.cells.map((c, i) => (
                <Cell
                  key={grid.columns[i]!.key}
                  score={c}
                  title={`${aspectLabel(r.aspect)}, ${grid.columns[i]!.label}`}
                />
              ))}
              <Cell score={r.total} title={`${aspectLabel(r.aspect)}, total`} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Legend() {
  return (
    <p className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {(
        [
          ["-2", "Resta"],
          ["0", "Neutro"],
          ["2", "Suma"],
        ] as const
      ).map(([k, label]) => (
        <span key={k} className="flex items-center gap-1.5">
          <span className={cn("size-3 rounded-sm", TONE[k])} aria-hidden />
          {label}
        </span>
      ))}
      <span>De −2 a +2. Abajo, cuántas veces lo mencionaron.</span>
    </p>
  );
}

/** Un número por mes, con su barra. Para NPS (−100 a 100) y pulso (1 a 5). */
export function MonthStrip({
  items,
  testId,
}: {
  items: {
    label: string;
    value: string | null;
    size: number;
    low: boolean;
    n: number;
  }[];
  testId: string;
}) {
  return (
    <ol className="flex gap-1 overflow-x-auto" data-testid={testId}>
      {items.map((m) => (
        <li
          key={m.label}
          className="flex min-w-10 flex-1 flex-col items-center gap-1 text-xs"
          title={
            m.value
              ? `${m.label}: ${m.value}, ${m.n} ${m.n === 1 ? "respuesta" : "respuestas"}`
              : `${m.label}: sin respuestas`
          }
        >
          <span className="font-medium tabular-nums">{m.value ?? "·"}</span>
          <span className="flex h-12 w-full max-w-6 items-end">
            <span
              className={cn(
                "w-full rounded-t",
                m.low ? "bg-[#ec4647]" : "bg-[#257de0]",
              )}
              style={{ height: `${m.value ? Math.max(4, m.size * 100) : 0}%` }}
            />
          </span>
          <span className="whitespace-nowrap text-muted-foreground">
            {m.label}
          </span>
        </li>
      ))}
    </ol>
  );
}
