// Mapa de satisfacción: qué suma y qué resta, por mes, por unidad, por tipo de viaje y en cada momento
// del recorrido del huésped. NPS y pulso son respuestas directas (VERIFICADO); los temas los lee la IA
// en lo que escriben (PROXY).
import type { Metadata } from "next";
import { Star } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { dec } from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  HeatGrid,
  Legend,
  MonthStrip,
  signed,
} from "@/components/satisfaction/grid";
import { SEGMENT_LABEL, type Segment } from "@/domain/offers/moments";
import {
  aspectLabel,
  SOURCE_LABEL,
  STAGE_LABEL,
} from "@/domain/satisfaction/aspects";
import {
  buildGrid,
  buildStages,
  MIN_NPS,
  monthsBack,
  mostValued,
  npsOf,
  pulseOf,
  topProblems,
  type Grid,
} from "@/domain/satisfaction/map";
import { getPanelContext } from "@/lib/auth";
import { formatDate, toLocalDateString } from "@/lib/dates";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { loadMap, loadQuotes } from "./data";
import { SATISFACTION_TABS } from "./tabs";

export const metadata: Metadata = { title: "Satisfacción" };

const PERIODS = [3, 6, 12];
const MONTHS = "ene feb mar abr may jun jul ago sep oct nov dic".split(" ");
const monthLabel = (m: string) => MONTHS[Number(m.slice(5)) - 1]!;
const segmentLabel = (s: string) => SEGMENT_LABEL[s as Segment] ?? s;
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export default async function SatisfactionPage({
  searchParams,
}: PageProps<"/satisfaccion">) {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p)
    return (
      <EmptyState
        icon={<Star />}
        title="Satisfacción"
        description="Elegí un alojamiento."
      />
    );
  const asked = Number(textParam((await searchParams).meses));
  const count = PERIODS.includes(asked) ? asked : 6;
  const months = monthsBack(
    toLocalDateString(new Date(), "America/Argentina/Buenos_Aires").slice(0, 7),
    count,
  );
  const from = `${months[0]}-01`;
  const db = await createClient();
  const [d, quotes] = await Promise.all([
    loadMap(db, p.id, from),
    loadQuotes(db, p.id, from),
  ]);

  const nps = npsOf(d.nps);
  const pulse = pulseOf(d.pulse);
  const problems = topProblems(d);
  const valued = mostValued(d.segments);
  const units = [...new Map(d.units.map((u) => [u.unit_id, u.unit]))]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "es", { numeric: true }));
  const segments = [...new Set(d.segments.map((s) => s.segment))].map(
    (key) => ({ key, label: segmentLabel(key) }),
  );
  const maps = [
    {
      title: "Temas por mes",
      id: "mes",
      grid: buildGrid(
        d.months,
        months.map((key) => ({ key, label: monthLabel(key) })),
        (r) => r.month,
      ),
    },
    {
      title: "Temas por unidad",
      id: "unidad",
      grid: buildGrid(d.units, units, (r) => r.unit_id),
    },
    {
      title: "Temas por tipo de viaje",
      id: "segmento",
      grid: buildGrid(d.segments, segments, (r) => r.segment),
    },
  ];
  const stages = buildStages(d.stages);
  const most = Math.max(1, ...stages.flatMap((s) => [s.positive, s.negative]));
  const empty = !nps && !pulse && maps[0]!.grid.rows.length === 0;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Satisfacción"
        description="Qué valoran tus huéspedes, qué les molesta y dónde pasa."
        actions={
          <nav
            className="flex gap-1 rounded-lg border border-border p-1 text-sm"
            aria-label="Período"
          >
            {PERIODS.map((m) => (
              <Link
                key={m}
                href={`/satisfaccion?meses=${m}`}
                aria-current={m === count ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1",
                  m === count
                    ? "bg-foreground text-background"
                    : "text-muted-foreground hover:bg-muted",
                )}
              >
                {m} meses
              </Link>
            ))}
          </nav>
        }
      />
      <Tabs items={SATISFACTION_TABS} current="/satisfaccion" />
      {p.isDemo && (
        <p
          className="mt-4 text-xs text-muted-foreground"
          data-testid="demo-note"
        >
          Datos de demostración: las respuestas y los comentarios no son reales.
        </p>
      )}
      {empty ? (
        <EmptyState
          className="mt-8"
          icon={<Star />}
          title="Todavía no hay respuestas en este período"
          description="Aparecen solas cuando los huéspedes contestan el pulso o la encuesta. También podés subir tus reseñas."
          action={
            <ButtonLink href="/satisfaccion/resenas">Subir reseñas</ButtonLink>
          }
        />
      ) : (
        <div className="mt-5 space-y-5">
          <div className="grid gap-5 lg:grid-cols-2">
            <Section
              title="Recomendación (NPS)"
              testId="nps"
              aside={<ConfidenceBadge level="verified" />}
            >
              {nps ? (
                <>
                  <p className="text-3xl font-semibold" data-testid="nps-value">
                    {nps.value}
                  </p>
                  <p className="mb-4 text-sm text-muted-foreground">
                    {nps.n} {nps.n === 1 ? "respuesta" : "respuestas"} a la
                    encuesta de salida. De −100 a 100: el porcentaje que puso 9
                    o 10 menos el que puso 6 o menos.
                    {nps.n < MIN_NPS &&
                      " Son pocas respuestas: tomalo como pista."}
                  </p>
                  <MonthStrip
                    testId="nps-meses"
                    items={months.map((m) => {
                      const v = npsOf(d.nps.filter((r) => r.month === m));
                      return {
                        label: monthLabel(m),
                        value: v ? String(v.value) : null,
                        size: v ? Math.abs(v.value) / 100 : 0,
                        low: (v?.value ?? 0) < 0,
                        n: v?.n ?? 0,
                      };
                    })}
                  />
                </>
              ) : (
                <Soft>Todavía nadie contestó la encuesta de salida.</Soft>
              )}
            </Section>
            <Section
              title="Pulso del segundo día"
              testId="pulso"
              aside={<ConfidenceBadge level="verified" />}
            >
              {pulse ? (
                <>
                  <p
                    className="text-3xl font-semibold"
                    data-testid="pulse-value"
                  >
                    {dec(pulse.avg, 1)}{" "}
                    <span className="text-base font-normal text-muted-foreground">
                      de 5
                    </span>
                  </p>
                  <p className="mb-4 text-sm text-muted-foreground">
                    {pulse.n} {pulse.n === 1 ? "respuesta" : "respuestas"},{" "}
                    {pulse.low} de 3 o menos.
                  </p>
                  <MonthStrip
                    testId="pulso-meses"
                    items={months.map((m) => {
                      const v = pulseOf(d.pulse.filter((r) => r.month === m));
                      return {
                        label: monthLabel(m),
                        value: v ? dec(v.avg, 1) : null,
                        size: v ? v.avg / 5 : 0,
                        low: (v?.avg ?? 5) <= 3,
                        n: v?.n ?? 0,
                      };
                    })}
                  />
                </>
              ) : (
                <Soft>
                  Todavía nadie contestó &quot;¿Cómo va todo?&quot;. Le llega a
                  cada huésped el segundo día y está siempre en el conserje.
                </Soft>
              )}
            </Section>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Section
              title="Para resolver primero"
              testId="problemas"
              aside={<ConfidenceBadge level="proxy" />}
            >
              {problems.length ? (
                <ol className="divide-y divide-border">
                  {problems.map((x) => (
                    <li key={x.aspect} className="py-2.5 text-sm">
                      <p className="font-medium">{aspectLabel(x.aspect)}</p>
                      <p className="text-muted-foreground">
                        {x.negative} de {x.n} menciones en contra.
                        {x.units.length > 0 &&
                          ` Se repite en ${x.units
                            .map((u) => `${u.name} (${u.negative})`)
                            .join(", ")}.`}
                      </p>
                    </li>
                  ))}
                </ol>
              ) : (
                <Soft>Ningún tema junta 3 quejas en este período.</Soft>
              )}
            </Section>
            <Section
              title="Lo más valorado"
              testId="valorado"
              aside={<ConfidenceBadge level="proxy" />}
            >
              {valued.length ? (
                <dl className="divide-y divide-border">
                  {valued.map((s) => (
                    <div key={s.segment} className="py-2.5 text-sm">
                      <dt className="font-medium">{segmentLabel(s.segment)}</dt>
                      <dd className="text-muted-foreground">
                        {s.top
                          .map(
                            (t) => `${aspectLabel(t.aspect)} (${t.positive})`,
                          )
                          .join(", ")}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <Soft>Hacen falta al menos 3 elogios sobre un mismo tema.</Soft>
              )}
            </Section>
          </div>

          {maps.map((m) => (
            <MapSection key={m.id} {...m} />
          ))}

          <Section
            title="Recorrido del huésped"
            testId="recorrido"
            aside={<ConfidenceBadge level="proxy" />}
          >
            <p className="mb-3 text-sm text-muted-foreground">
              Qué suma y qué resta en cada momento, según lo que cuentan.
            </p>
            <ol className="divide-y divide-border">
              {stages.map((s) => (
                <li
                  key={s.stage}
                  data-stage={s.stage}
                  className="grid gap-x-4 gap-y-1 py-2.5 text-sm sm:grid-cols-[9rem_1fr_1fr]"
                >
                  <span className="font-medium">{STAGE_LABEL[s.stage]}</span>
                  {s.positive + s.negative === 0 ? (
                    <span className="text-muted-foreground sm:col-span-2">
                      Sin menciones
                    </span>
                  ) : (
                    <>
                      <Side
                        n={s.positive}
                        most={most}
                        sign="Suma"
                        aspect={s.adds}
                        color="bg-[#257de0]"
                      />
                      <Side
                        n={s.negative}
                        most={most}
                        sign="Resta"
                        aspect={s.subtracts}
                        color="bg-[#ec4647]"
                      />
                    </>
                  )}
                </li>
              ))}
            </ol>
          </Section>

          <div className="grid gap-5 lg:grid-cols-2">
            <Quotes
              title="Lo que molestó"
              rows={quotes.bad}
              testId="citas-malas"
            />
            <Quotes
              title="Lo que gustó"
              rows={quotes.good}
              testId="citas-buenas"
            />
          </div>
        </div>
      )}
    </div>
  );
}

const Soft = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

function MapSection({
  title,
  id,
  grid,
}: {
  title: string;
  id: string;
  grid: Grid;
}) {
  if (!grid.rows.length) return null;
  return (
    <Section
      title={title}
      testId={`mapa-${id}`}
      aside={<ConfidenceBadge level="proxy" />}
    >
      <Legend />
      <HeatGrid
        grid={grid}
        testId={`grid-${id}`}
        caption={`${title}, de −2 a 2`}
      />
    </Section>
  );
}

function Side({
  n,
  most,
  sign,
  aspect,
  color,
}: {
  n: number;
  most: number;
  sign: string;
  aspect: string | null;
  color: string;
}) {
  return (
    <span>
      <span className="text-muted-foreground">
        {sign} {n}
        {aspect && `, sobre todo ${lower(aspectLabel(aspect))}`}
      </span>
      <span className="mt-1 block h-1.5" aria-hidden>
        <span
          className={cn("block h-full rounded-r", color)}
          style={{ width: `${(n / most) * 100}%` }}
        />
      </span>
    </span>
  );
}

function Quotes({
  title,
  rows,
  testId,
}: {
  title: string;
  rows: Awaited<ReturnType<typeof loadQuotes>>["bad"];
  testId: string;
}) {
  return (
    <Section title={title} testId={testId}>
      {rows.length ? (
        <ul className="divide-y divide-border">
          {rows.map((q) => (
            <li key={q.id} className="py-2.5">
              <blockquote className="text-sm wrap-anywhere">
                &ldquo;{q.quote}&rdquo;
              </blockquote>
              <p className="mt-1 text-xs text-muted-foreground">
                {[
                  `${aspectLabel(q.aspect)} (${signed(q.sentiment)})`,
                  q.units?.name,
                  q.segment && segmentLabel(q.segment),
                  SOURCE_LABEL[q.source],
                  formatDate(q.created_at),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <Soft>Nada en este período.</Soft>
      )}
    </Section>
  );
}
