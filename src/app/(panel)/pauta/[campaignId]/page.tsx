// Lectura de 4 partes de una campaña: gasto, frecuencia, CPM y costo por resultado de cada anuncio,
// siempre contra los otros anuncios de su mismo conjunto. Nunca se comparan conjuntos distintos.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  dec,
  Line,
  NONE,
  Notice,
  pct,
  PeriodNav,
  roas,
} from "@/components/ads/parts";
import { Section } from "@/components/desk/parts";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { fourParts, isFatigued, MIN_DEPOSITS } from "@/domain/metrics/ads";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import {
  loadAccounts,
  loadLastDays,
  loadPeriod,
  loadRanges,
  periodParam,
  PERIODS,
} from "../data";

export const metadata: Metadata = { title: "Campaña" };

const day = (d: string) => formatDate(`${d}T12:00:00Z`);
const ON = new Set(["ACTIVE", "ENABLED"]);

export default async function CampanaPage({
  params,
  searchParams,
}: PageProps<"/pauta/[campaignId]">) {
  const { campaignId } = await params;
  const days = periodParam(textParam((await searchParams).dias));
  if (!/^[0-9a-f-]{36}$/i.test(campaignId)) notFound();
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: c } = await db
    .from("ad_campaigns")
    .select(
      "id, external_id, name, ad_account_id, ad_sets(id, external_id, name, status, daily_budget_cents, ads(id, external_id, name, status, preview_url))",
    )
    .eq("id", campaignId)
    .maybeSingle();
  if (!c || !ctx.current) notFound();
  const account = (await loadAccounts(db, ctx.current.id)).find(
    (a) => a.id === c.ad_account_id,
  );
  // La campaña es de otro alojamiento que el elegido arriba.
  if (!account) notFound();
  const ranges = await loadRanges(db, account, days, ctx.current.isDemo);
  const [period, lastDays] = await Promise.all([
    loadPeriod(db, {
      propertyId: ctx.current.id,
      account,
      range: ranges.current,
      campaigns: new Set([c.external_id]),
      onlyOne: false,
      reachDays: days,
    }),
    loadLastDays(db, account.id, ranges.current.to),
  ]);
  const currency = account.currency === "USD" ? "USD" : "ARS";
  const money = (v: number | null) =>
    v === null ? NONE : formatMoney(v, currency, { cents: "never" });

  const sets = c.ad_sets
    .map((s) => {
      const ads = fourParts(
        s.ads
          .map((ad) => ({ ad, metrics: period.metrics("ad", ad.external_id) }))
          .filter((a) => a.metrics.spendCents > 0),
      );
      return {
        s,
        ads,
        m: period.metrics("adset", s.external_id),
        /** Con menos de 5 señas por anuncio, en promedio, se lee por el indicador temprano. */
        early:
          ads.reduce((n, a) => n + a.metrics.deposits, 0) <
          MIN_DEPOSITS * ads.length,
      };
    })
    .filter((x) => x.m.spendCents > 0)
    .sort((a, b) => b.m.spendCents - a.m.spendCents);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={c.name}
        description={`Del ${day(ranges.current.from)} al ${day(ranges.current.to)}. Cada anuncio se compara solo con los de su mismo conjunto.`}
        actions={
          <PeriodNav path={`/pauta/${c.id}`} days={days} options={PERIODS} />
        }
      />
      <Link
        href={`/pauta?dias=${days}`}
        className="inline-block text-sm underline underline-offset-4"
      >
        Volver a Pauta
      </Link>
      {ctx.current.isDemo && (
        <p className="text-xs text-muted-foreground">
          Datos de demostración: los anuncios y los montos no son reales.
        </p>
      )}
      {sets.length === 0 && (
        <p className="text-sm">No hubo gasto en este período.</p>
      )}
      {sets.map(({ s, ads, m, early }) => (
        <Section
          key={s.id}
          title={s.name}
          testId="conjunto"
          aside={
            <span className="text-sm text-muted-foreground tabular-nums">
              {money(m.spendCents)}
              {s.daily_budget_cents
                ? ` · ${money(Number(s.daily_budget_cents))} por día`
                : ""}
            </span>
          }
        >
          {ads.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {early
                ? "Todavía hay pocas señas (menos de 5 por anuncio): para elegir creativo, mirá el costo por calificada."
                : "Ya hay señas para decidir: mirá el costo por seña."}
            </p>
          )}
          {ads.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Esta plataforma informa hasta el conjunto, sin separar anuncios.
              Costo por seña: {money(m.costPerDepositCents.value)}. Costo por
              calificada: {money(m.cpqlCents.value)}.
            </p>
          ) : (
            <ul className="mt-3 grid gap-3 lg:grid-cols-2">
              {ads.map(({ ad, metrics: x, spendShare, position }) => {
                const tired =
                  ON.has(ad.status ?? "") &&
                  isFatigued(lastDays.get(ad.external_id) ?? []);
                const rank = (n: number | null) =>
                  n !== null && ads.length > 1 ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      {n}º de {ads.length}
                    </span>
                  ) : null;
                return (
                  <li
                    key={ad.id}
                    className="rounded-lg border border-border p-4"
                    data-testid="anuncio"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-medium break-words">{ad.name}</h3>
                      {!ON.has(ad.status ?? "") && (
                        <Badge variant="outline">Apagado</Badge>
                      )}
                      {tired && (
                        <Badge
                          variant="outline"
                          className="border-warning/60 bg-warning/20"
                        >
                          Cansado
                        </Badge>
                      )}
                      {ad.preview_url && (
                        <a
                          href={ad.preview_url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs underline underline-offset-4"
                        >
                          Ver anuncio
                        </a>
                      )}
                    </div>
                    <h4 className="mt-3 text-xs font-semibold">Las 4 partes</h4>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Line label="1. Gasto" confidence="verified">
                        {money(x.spendCents)}
                        <span className="text-xs font-normal text-muted-foreground">
                          {pct(spendShare)} del conjunto
                        </span>
                      </Line>
                      <Line
                        label="2. Frecuencia"
                        confidence={
                          x.frequency.value === null
                            ? null
                            : x.frequency.confidence
                        }
                      >
                        {dec(x.frequency.value)}
                        {rank(position.frequency)}
                      </Line>
                      <Line label="3. CPM" confidence="verified">
                        {money(x.cpmCents)}
                        {rank(position.cpm)}
                      </Line>
                      <Line
                        label={
                          early
                            ? "4. Costo por calificada"
                            : "4. Costo por seña"
                        }
                        confidence={
                          early
                            ? x.qualified
                              ? x.cpqlCents.confidence
                              : null
                            : x.deposits
                              ? x.costPerDepositCents.confidence
                              : null
                        }
                      >
                        {early
                          ? money(x.cpqlCents.value)
                          : money(x.costPerDepositCents.value)}
                        {rank(early ? position.cpql : position.costPerDeposit)}
                      </Line>
                    </dl>
                    <h4 className="mt-4 text-xs font-semibold">Resultado</h4>
                    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3">
                      <Line
                        label={
                          early ? "Costo por seña" : "Costo por calificada"
                        }
                        confidence={
                          early
                            ? x.deposits
                              ? x.costPerDepositCents.confidence
                              : null
                            : x.qualified
                              ? x.cpqlCents.confidence
                              : null
                        }
                      >
                        {early
                          ? money(x.costPerDepositCents.value)
                          : money(x.cpqlCents.value)}
                      </Line>
                      <Line
                        label="ROAS real"
                        confidence={x.deposits ? x.roas.confidence : null}
                      >
                        {roas(x.roas.value)}
                      </Line>
                      <Line
                        label="De calificada a seña"
                        confidence={
                          x.qualified ? x.leadToDeposit.confidence : null
                        }
                      >
                        {pct(x.leadToDeposit.value)}
                        <span className="text-xs font-normal text-muted-foreground">
                          {x.deposits} de {x.qualified}
                        </span>
                      </Line>
                      <Line label="CTR saliente" confidence="verified">
                        {pct(x.outboundCtr, 2)}
                      </Line>
                      {x.hookRate !== null && (
                        <Line label="Hook rate" confidence="verified">
                          {pct(x.hookRate)}
                        </Line>
                      )}
                      {x.holdRate !== null && (
                        <Line label="Hold rate" confidence="verified">
                          {pct(x.holdRate)}
                        </Line>
                      )}
                    </dl>
                  </li>
                );
              })}
            </ul>
          )}
        </Section>
      ))}
      {sets.length > 0 && (
        <Notice>
          El puesto va de menor a mayor: en frecuencia, CPM y costos, 1º es el
          más bajo. Cuando la frecuencia es PROXY es el promedio por día, que da
          más bajo que la del período entero.
        </Notice>
      )}
    </div>
  );
}
