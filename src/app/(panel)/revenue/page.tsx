// Panel de gerencia de un mes: ocupación, tarifa, ingresos, lo que deja cada canal, el embudo de ventas,
// los tiempos de respuesta, los extras, la ocupación de equilibrio y cómo viene la venta de los meses
// que siguen. Cada número con su etiqueta (docs/METRICAS.md).
import type { Metadata } from "next";
import { Metric, pct } from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { Section, Tabs } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  Bars,
  cash,
  Columns,
  DemoNote,
  MonthNav,
  NoFinance,
  PickProperty,
  REVENUE_TABS,
} from "@/components/revenue/parts";
import { SEGMENT_LABEL, type Segment } from "@/domain/offers/moments";
import { lowest } from "@/domain/metrics/ads";
import {
  cashWindows,
  kpisOf,
  monthName,
  monthOf,
  monthShort,
  shiftMonth,
  waitText,
} from "@/domain/revenue/panel";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { BOOKING_CHANNEL } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";
import { loadOutlook, loadPanel } from "./data";

export const metadata: Metadata = { title: "Revenue y finanzas" };

const TITLE = "Revenue y finanzas";
const BAND: Record<string, string> = {
  madrugada: "Madrugada (0 a 8)",
  mañana: "Mañana (8 a 13)",
  tarde: "Tarde (13 a 20)",
  noche: "Noche (20 a 24)",
};
const channelName = (c: string) =>
  BOOKING_CHANNEL[c as keyof typeof BOOKING_CHANNEL] ?? c;

export default async function RevenuePage({
  searchParams,
}: PageProps<"/revenue">) {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title={TITLE} />;
  if (!(await canSeeFinance(ctx, p))) return <NoFinance title={TITLE} />;
  const today = toLocalDateString(new Date());
  const month = monthOf(textParam((await searchParams).mes), today);
  const prev = monthOf(shiftMonth(month.key, -1), today);
  const db = await createClient();
  const [d, before, outlook] = await Promise.all([
    loadPanel(db, p.id, month.from, month.to),
    loadPanel(db, p.id, prev.from, prev.to),
    loadOutlook(db, p.id),
  ]);
  const k = kpisOf(d);
  const b = kpisOf(before);
  const money = (v: number | null) => cash(v, d.currency);
  const whole = (v: number | null) => (v === null ? "Sin dato" : String(v));
  const open = month.to >= today;
  const row = outlook.months.find((m) => m.month.slice(0, 7) === month.key);
  const windows = cashWindows(outlook.cash);
  const answered = d.response;
  // Los meses vacíos del principio son de antes de empezar a cargar reservas.
  const firstSold = outlook.months.findIndex((m) => m.nights_sold > 0);
  const months = firstSold < 0 ? [] : outlook.months.slice(firstSold);
  const hasMark = months.some((m) => m.break_even_occupancy !== null);
  const paceLabel = lowest(outlook.pace.map((x) => x.confidence));
  const noYear = outlook.pace.every((x) => x.last_year === 0);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={TITLE}
        description="Los números del mes, contra el mes anterior."
        actions={<MonthNav path="/revenue" month={month.key} />}
      />
      <Tabs items={REVENUE_TABS} current="/revenue" />
      {p.isDemo && <DemoNote />}
      {open && (
        <p className="text-sm text-muted-foreground" data-testid="mes-abierto">
          {month.from > today
            ? "Este mes todavía no empezó"
            : "Este mes no terminó"}
          : se cuenta lo reservado hasta hoy.
        </p>
      )}

      <div
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        data-testid="kpis"
      >
        <Metric
          label="Ocupación"
          now={k.occupancy}
          before={b.occupancy}
          format={(v) => pct(v)}
          confidence="verified"
          good="up"
          points
          big
          detail={`${k.nights} noches vendidas de ${d.stay.available}`}
          testId="kpi-ocupacion"
        />
        <Metric
          label="Facturación"
          now={k.revenueCents}
          before={b.revenueCents}
          format={money}
          confidence="verified"
          good="up"
          big
          detail={`${money(d.stay.extras)} son extras`}
          testId="kpi-facturacion"
        />
        <Metric
          label="Tarifa promedio por noche (ADR)"
          now={k.adrCents}
          before={b.adrCents}
          format={money}
          confidence="verified"
          good="up"
          testId="kpi-adr"
        />
        <Metric
          label="Ingreso por unidad disponible (RevPAR)"
          now={k.revparCents}
          before={b.revparCents}
          format={money}
          confidence="verified"
          good="up"
          detail="Tarifa por ocupación, por noche"
          testId="kpi-revpar"
        />
        <Metric
          label="Con extras incluidos (TRevPAR)"
          now={k.trevparCents}
          before={b.trevparCents}
          format={money}
          confidence="verified"
          good="up"
          testId="kpi-trevpar"
        />
        <Metric
          label="Reservas directas"
          now={k.directShare}
          before={b.directShare}
          format={(v) => pct(v)}
          confidence="verified"
          good="up"
          points
          detail="De las que llegan en el mes"
          testId="kpi-directas"
        />
        <Metric
          label="Comisiones de portales"
          now={k.commission.value}
          before={b.commission.value}
          format={money}
          confidence={k.commission.confidence}
          good="down"
          testId="kpi-comisiones"
        />
        <Metric
          label="Comisiones que no pagaste"
          now={k.avoided.value}
          before={b.avoided.value}
          format={money}
          confidence={k.avoided.confidence}
          good="up"
          detail={`${d.avoided.reservations} reservas directas`}
          testId="kpi-ahorro"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Lo que dejó cada canal" testId="canales">
          <p className="mb-4 text-sm text-muted-foreground">
            Lo vendido a los que llegan en el mes, menos la comisión y el costo
            del medio de pago.
          </p>
          {d.channels.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay llegadas en este mes.
            </p>
          ) : (
            <Bars
              testId="canales-lista"
              items={[...d.channels]
                .sort((x, y) => y.net - x.net)
                .map((c) => ({
                  key: `${c.channel}-${c.currency}`,
                  label: channelName(c.channel),
                  value: c.currency === d.currency ? c.net : 0,
                  text: cash(c.net, c.currency),
                  confidence: c.confidence,
                  detail: `${c.reservations} ${c.reservations === 1 ? "reserva" : "reservas"}, vendió ${cash(c.total, c.currency)}${c.commission > 0 ? `, comisión ${cash(c.commission, c.currency)}` : ""}`,
                }))}
            />
          )}
          {d.channels.some((c) => c.confidence === "hypothesis") && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border p-3 text-sm">
              <p>
                Falta cargar la comisión real de algún portal: por ahora es una
                estimación.
              </p>
              <ButtonLink variant="outline" size="sm" href="/revenue/costos">
                Cargar comisiones
              </ButtonLink>
            </div>
          )}
        </Section>

        <Section
          title="De la consulta a la seña"
          testId="embudo"
          aside={<ConfidenceBadge level="verified" />}
        >
          <Bars
            items={[
              {
                key: "inquiries",
                label: "Consultas",
                value: d.funnel.inquiries,
                text: String(d.funnel.inquiries),
              },
              {
                key: "qualified",
                label: "Calificadas (con fecha y personas)",
                value: d.funnel.stages.qualified,
                text: String(d.funnel.stages.qualified),
              },
              {
                key: "quoted",
                label: "Recibieron cotización",
                value: d.funnel.stages.quoted,
                text: String(d.funnel.stages.quoted),
                detail:
                  k.quoteRate === null
                    ? undefined
                    : `${pct(k.quoteRate)} de las calificadas`,
              },
              {
                key: "deposits",
                label: "Señaron",
                value: d.funnel.stages.deposits,
                text: String(d.funnel.stages.deposits),
                detail:
                  k.depositRate === null
                    ? undefined
                    : `${pct(k.depositRate)} de las cotizadas`,
              },
            ]}
          />
          <dl className="mt-5 space-y-3 border-t border-border pt-4 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">Plata en la mesa</dt>
              <dd className="font-medium tabular-nums">
                {money(d.funnel.on_table.cents)} en {d.funnel.on_table.quotes}{" "}
                cotizaciones vencidas
              </dd>
            </div>
            <div
              className="flex flex-wrap justify-between gap-2"
              data-testid="respuesta"
            >
              <dt className="text-muted-foreground">Primera respuesta</dt>
              <dd className="font-medium tabular-nums">
                {answered.median === null
                  ? "Sin consultas contestadas"
                  : `La mitad en menos de ${waitText(answered.median)}`}
              </dd>
            </div>
            {d.response_bands.map((x) => (
              <div
                key={x.band}
                className="flex flex-wrap justify-between gap-2 pl-3 text-muted-foreground"
              >
                <dt>{BAND[x.band] ?? x.band}</dt>
                <dd className="tabular-nums">
                  {waitText(x.median)} ({x.n})
                </dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section
          title="Extras por tipo de huésped"
          testId="extras"
          aside={<ConfidenceBadge level="verified" />}
        >
          {d.extras.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Todavía no empezó ninguna estadía de este mes.
            </p>
          ) : (
            <Bars
              items={d.extras
                .map((e) => ({ ...e, per: e.stays ? e.cents / e.stays : 0 }))
                .sort((x, y) => y.per - x.per)
                .map((e) => ({
                  key: e.segment,
                  label: SEGMENT_LABEL[e.segment as Segment] ?? e.segment,
                  value: e.per,
                  text: `${money(e.per)} por estadía`,
                  detail: `${e.with_extras} de ${e.stays} compraron algo, ${money(e.cents)} en total`,
                }))}
            />
          )}
        </Section>

        <Section
          title="Caja que viene"
          testId="caja-proyectada"
          aside={<ConfidenceBadge level="proxy" />}
        >
          <dl className="space-y-3 text-sm">
            {windows.map((w) => (
              <div
                key={w.days}
                className="flex flex-wrap justify-between gap-2"
              >
                <dt className="text-muted-foreground">
                  Próximos {w.days} días
                </dt>
                <dd className="text-right tabular-nums">
                  <span className="font-medium">{money(w.dueCents)}</span> por
                  cobrar
                  <span className="block text-xs text-muted-foreground">
                    {money(w.heldCents)} ya cobrado en señas
                  </span>
                </dd>
              </div>
            ))}
          </dl>
          {outlook.other_cash.map((c) => (
            <p key={c.currency} className="mt-3 text-sm">
              En la otra moneda: {cash(c.due_90d_cents, c.currency)} por cobrar
              en 90 días.
            </p>
          ))}
          <p className="mt-4 text-xs text-muted-foreground">
            Saldos de reservas confirmadas y de quienes están alojados. Si
            alguno cancela, baja.
          </p>
        </Section>
      </div>

      <Section title="Ocupación mes a mes" testId="meses">
        <Columns
          label="Ocupación por mes"
          max={1}
          items={months.map((m) => ({
            key: m.month.slice(0, 7),
            label: monthShort(m.month),
            value: m.occupancy ?? 0,
            text: pct(m.occupancy),
            mark: m.break_even_occupancy,
            soft: m.month.slice(0, 7) >= today.slice(0, 7),
          }))}
        />
        <p className="mt-3 text-xs text-muted-foreground">
          Barra más clara: el mes no terminó, es lo reservado hasta hoy.
          {hasMark &&
            " Raya: la ocupación de equilibrio, con la que se cubren los costos fijos."}
        </p>
        <div
          className="mt-4 border-t border-border pt-4 text-sm"
          data-testid="equilibrio"
        >
          {row?.break_even_occupancy != null ? (
            <p className="flex flex-wrap items-center gap-2">
              <span>
                En {monthName(month.key)}, los costos fijos se cubren con el{" "}
                <strong className="tabular-nums">
                  {pct(row.break_even_occupancy)}
                </strong>{" "}
                de ocupación. Cada noche deja{" "}
                {money(row.margin_per_night_cents)}.
              </span>
              <ConfidenceBadge level={row.break_even_confidence} />
            </p>
          ) : (
            <p className="text-muted-foreground">
              Para saber con cuánta ocupación cubrís los costos fijos, cargalos
              en Costos y comisiones.
            </p>
          )}
        </div>
      </Section>

      <Section
        title="Cómo vienen los próximos meses"
        testId="pace"
        aside={<ConfidenceBadge level={paceLabel} />}
      >
        <ul className="divide-y divide-border text-sm">
          {outlook.pace.map((x) => (
            <li
              key={x.month}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
            >
              <span className="first-letter:uppercase">
                {monthName(x.month.slice(0, 7))}
              </span>
              <span className="tabular-nums">
                <strong>{x.nights}</strong> noches reservadas
                {!noYear && (
                  <span className="text-muted-foreground">
                    {" "}
                    (el año pasado, a esta altura, {x.last_year})
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">
          Se cuentan los próximos 120 días, desde hoy.{" "}
          {noYear
            ? "Todavía no hay un año anterior cargado para comparar. "
            : ""}
          En los últimos 7 días entraron {whole(outlook.pickup.reservations)}{" "}
          reservas nuevas por {money(outlook.pickup.total)}.
        </p>
      </Section>
    </div>
  );
}
