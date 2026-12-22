// Copiloto: preguntas en castellano sobre los números del alojamiento elegido, con el período, la
// etiqueta de confianza y un gráfico cuando ayuda. Cada persona ve solo sus preguntas.
import type { Metadata } from "next";
import { Section } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import {
  Bars,
  cash,
  Columns,
  DemoNote,
  NoFinance,
  PickProperty,
} from "@/components/revenue/parts";
import { CopilotAnswer } from "@/ai/copilot/ask";
import { VIEW_LABEL } from "@/ai/copilot/views";
import { monthName, shiftMonth } from "@/domain/revenue/panel";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime, toLocalDateString } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { AskBox } from "./ask-box";

export const metadata: Metadata = { title: "Copiloto" };
export const maxDuration = 120;

const number = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 });

function Chart({ chart }: { chart: NonNullable<CopilotAnswer["chart"]> }) {
  const format = (v: number) =>
    chart.unit === "ars" || chart.unit === "usd"
      ? cash(Math.round(v * 100), chart.unit === "usd" ? "USD" : "ARS")
      : `${number.format(v)}${chart.unit === "percent" ? "%" : ""}`;
  // En columnas no entran montos largos: en miles.
  const short = (v: number) =>
    (chart.unit === "ars" || chart.unit === "usd") && Math.abs(v) >= 10_000
      ? `${number.format(Math.round(v / 1000))} mil`
      : format(v);
  const items = chart.points.map((x, i) => ({
    key: `${i}`,
    label: x.label,
    value: x.value,
    text: format(x.value),
  }));
  return (
    <figure
      className="mt-4 rounded-lg border border-border p-4"
      data-testid="grafico"
    >
      <figcaption className="mb-3 text-sm font-medium">
        {chart.title}
      </figcaption>
      {chart.kind === "line" ? (
        <Columns
          label={chart.title}
          items={items.map((i) => ({ ...i, text: short(i.value) }))}
        />
      ) : (
        <Bars items={items} />
      )}
    </figure>
  );
}

export default async function CopilotPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Copiloto" />;
  if (!(await canSeeFinance(ctx, p))) return <NoFinance title="Copiloto" />;
  const { data } = await (
    await createClient()
  )
    .from("copilot_questions")
    .select("id, question, answer, created_at")
    .eq("property_id", p.id)
    .order("created_at", { ascending: false })
    .limit(15);
  const last = monthName(
    shiftMonth(toLocalDateString(new Date()).slice(0, 7), -1),
  ).split(" ")[0];
  const answers = (data ?? []).flatMap((q) => {
    const a = CopilotAnswer.safeParse(q.answer);
    return a.success ? [{ ...q, answer: a.data }] : [];
  });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Copiloto"
        description={`Preguntá lo que quieras sobre los números de ${p.name}. Solo lee: no cambia nada.`}
      />
      {p.isDemo && <DemoNote />}
      <AskBox
        key={p.id}
        propertyId={p.id}
        examples={[
          `¿Cuánto dejó cada canal en ${last}, neto de comisiones?`,
          "¿Qué tipo de huésped gasta más en extras?",
          "¿Cuánta plata tengo por cobrar este mes?",
        ]}
      />
      {answers.length === 0 ? (
        <p
          className="text-sm text-muted-foreground"
          data-testid="sin-preguntas"
        >
          Tus preguntas y las respuestas van a quedar acá.
        </p>
      ) : (
        <div className="space-y-4" data-testid="respuestas">
          {answers.map((q) => {
            const a = q.answer;
            return (
              <Section key={q.id} title={q.question} testId="respuesta">
                <p
                  className="text-sm leading-relaxed whitespace-pre-line"
                  data-testid="texto"
                >
                  {a.answer}
                </p>
                {a.chart && a.chart.points.length > 1 && (
                  <Chart chart={a.chart} />
                )}
                <div className="mt-4 space-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground">
                  {(a.views.length > 0 || a.period) && (
                    <p className="flex flex-wrap items-center gap-2">
                      <ConfidenceBadge level={a.confidence} />
                      {a.period && <span>Período: {a.period}</span>}
                    </p>
                  )}
                  {a.confidence_note && <p>{a.confidence_note}</p>}
                  {a.missing && <p>Falta el dato: {a.missing}</p>}
                  <p>
                    {a.views.length > 0 &&
                      `Fuente: ${a.views
                        .map((v) => {
                          const name = v.replace("analytics.", "");
                          return VIEW_LABEL[name] ?? name;
                        })
                        .join(", ")}. `}
                    {formatDateTime(q.created_at)}
                  </p>
                </div>
              </Section>
            );
          })}
        </div>
      )}
    </div>
  );
}
