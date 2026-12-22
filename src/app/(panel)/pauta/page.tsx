// Pauta: cuánto cuesta cada seña y cuánto deja cada peso, por cuenta y por campaña. Manda el costo por
// seña y el ROAS real; el costo por consulta calificada es el indicador temprano (docs/METRICAS.md).
import type { Metadata } from "next";
import { Megaphone } from "lucide-react";
import Link from "next/link";
import { ADS_TABS } from "@/components/ads/creative-parts";
import {
  dec,
  Line,
  Metric,
  NONE,
  Notice,
  pct,
  PeriodNav,
  roas,
} from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { PLATFORM_LABEL } from "@/domain/conversions/health";
import {
  isFatigued,
  MATURE_DAYS,
  MIN_DEPOSITS,
  worseLeads,
} from "@/domain/metrics/ads";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime, toLocalDateString } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { refreshNowAction } from "./actions";
import {
  loadAccounts,
  loadLastDays,
  loadPeriod,
  loadRanges,
  periodParam,
  PERIODS,
  type Account,
} from "./data";

export const metadata: Metadata = { title: "Pauta" };
export const maxDuration = 300;

const day = (d: string) => formatDate(`${d}T12:00:00Z`);

export default async function PautaPage({ searchParams }: PageProps<"/pauta">) {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        className="mt-8"
        icon={<Megaphone />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  const days = periodParam(textParam((await searchParams).dias));
  const db = await createClient();
  const accounts = await loadAccounts(db, current.id);
  const editable = canManage(ctx, current.orgId, current.id);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <PageHeader
          title="Pauta"
          description="Cuánto cuesta cada seña y cuánto deja cada peso que se pone en anuncios."
          actions={<PeriodNav path="/pauta" days={days} options={PERIODS} />}
        />
        <Tabs items={ADS_TABS} current="/pauta" />
      </div>
      {current.isDemo && (
        <p className="text-xs text-muted-foreground" data-testid="demo-note">
          Datos de demostración: la cuenta, los anuncios y los montos no son
          reales.
        </p>
      )}
      {accounts.length === 0 ? (
        <EmptyState
          icon={<Megaphone />}
          title="Todavía no hay una cuenta publicitaria"
          description="Se conecta desde Integraciones, en Cuentas publicitarias."
          action={
            <ButtonLink href="/integraciones">Ir a Integraciones</ButtonLink>
          }
        />
      ) : (
        <>
          {accounts.map((a) => (
            <AccountReport
              key={a.id}
              account={a}
              propertyId={current.id}
              isDemo={current.isDemo}
              days={days}
              onlyOne={
                accounts.filter((x) => x.platform === a.platform).length === 1
              }
            />
          ))}
          {editable && (
            <ActionForm
              action={refreshNowAction}
              submit="Actualizar ahora"
              variant="outline"
              hidden={{ propertyId: current.id }}
              testId="pauta-actualizar"
            />
          )}
        </>
      )}
    </div>
  );
}

async function AccountReport({
  account,
  propertyId,
  isDemo,
  days,
  onlyOne,
}: {
  account: Account;
  propertyId: string;
  isDemo: boolean;
  days: number;
  onlyOne: boolean;
}) {
  const db = await createClient();
  const [ranges, campaignsRes] = await Promise.all([
    loadRanges(db, account, days, isDemo),
    db
      .from("ad_campaigns")
      .select(
        "id, external_id, name, status, ad_sets(ads(external_id, name, status))",
      )
      .eq("ad_account_id", account.id)
      .order("name"),
  ]);
  const campaigns = campaignsRes.data ?? [];
  const base = {
    propertyId,
    account,
    campaigns: new Set(campaigns.map((c) => c.external_id)),
    onlyOne,
  };
  const [now, before, lastDays] = await Promise.all([
    loadPeriod(db, { ...base, range: ranges.current, reachDays: days }),
    loadPeriod(db, { ...base, range: ranges.previous }),
    loadLastDays(db, account.id, ranges.current.to),
  ]);
  const currency = account.currency === "USD" ? "USD" : "ARS";
  const money = (v: number | null) =>
    v === null ? NONE : formatMoney(v, currency, { cents: "never" });
  const m = now.metrics();
  const b = before.metrics();
  const platform = PLATFORM_LABEL[account.platform];
  const worse = worseLeads(
    { metrics: m, leads: now.leads },
    { metrics: b, leads: before.leads },
    toLocalDateString(new Date(), account.timezone),
  );
  const tired = campaigns.flatMap((c) =>
    c.ad_sets
      .flatMap((s) => s.ads)
      .filter(
        (a) =>
          (a.status === "ACTIVE" || a.status === "ENABLED") &&
          isFatigued(lastDays.get(a.external_id) ?? []),
      )
      .map((a) => ({ ...a, campaign: c })),
  );
  const rows = campaigns
    .map((c) => ({ c, m: now.metrics("campaign", c.external_id) }))
    .filter((r) => r.m.spendCents > 0 || r.m.qualified > 0)
    .sort((x, y) => y.m.spendCents - x.m.spendCents);
  const unknown = now.leads.filter((l) => !l.ad_id).length;

  return (
    <section
      className="space-y-4"
      aria-label={account.name ?? platform}
      data-testid="cuenta"
    >
      <div>
        <h2 className="font-heading text-xl font-semibold break-words">
          {account.name ?? `Cuenta de ${platform}`}
        </h2>
        <p className="text-sm text-muted-foreground">
          {platform} · del {day(ranges.current.from)} al{" "}
          {day(ranges.current.to)}, comparado con los {days} días anteriores
          {account.last_synced_at &&
            ` · números del ${formatDateTime(account.last_synced_at)}`}
        </p>
      </div>
      {ranges.first && ranges.first > ranges.previous.from && (
        <p className="text-xs text-muted-foreground" data-testid="sin-historia">
          Los números de esta cuenta empiezan el {day(ranges.first)}: el período
          anterior está incompleto y la comparación es orientativa.
        </p>
      )}
      {account.status === "error" && (
        <Notice>
          No se pudieron bajar los números nuevos: {account.last_error}. Lo que
          ves llega hasta {ranges.last ? day(ranges.last) : "la última bajada"}.
        </Notice>
      )}
      {worse && (
        <Notice testId="aviso-calidad">
          <strong>La pauta está trayendo consultas peores.</strong> El costo por
          consulta calificada bajó, pero de cada 100 calificadas antes señaban{" "}
          {dec(worse.from * 100, 0)} y ahora {dec(worse.to * 100, 0)}. Se
          comparan solo consultas que ya tuvieron {MATURE_DAYS} días para señar.
        </Notice>
      )}

      <div>
        <h3 className="text-sm font-semibold">Lo que define si sirve</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Metric
            testId="costo-por-sena"
            label="Costo por seña pagada"
            big
            now={m.costPerDepositCents.value}
            before={b.costPerDepositCents.value}
            format={money}
            confidence={m.costPerDepositCents.confidence}
            good="down"
            detail={`${m.deposits} ${m.deposits === 1 ? "seña" : "señas"} con ${money(m.spendCents)} de gasto`}
          />
          <Metric
            testId="roas-real"
            label="ROAS real"
            big
            now={m.roas.value}
            before={b.roas.value}
            format={roas}
            confidence={m.roas.confidence}
            good="up"
            detail={
              <>
                {money(m.revenueCents)} en reservas, con el valor total de cada
                una. Contando solo lo VERIFICADO: {roas(m.verifiedRoas)}
              </>
            }
          />
        </div>
      </div>
      {m.deposits < MIN_DEPOSITS && (
        <p className="text-sm text-muted-foreground" data-testid="pocas-senas">
          Con {m.deposits === 0 ? "cero señas" : "menos de 5 señas"} en el
          período, una sola reserva cambia mucho estos dos números. Para decidir
          creativos y conjuntos, mirá el indicador temprano.
        </p>
      )}

      <div>
        <h3 className="text-sm font-semibold">Indicador temprano</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <Metric
            testId="cpql"
            label="Costo por consulta calificada"
            now={m.cpqlCents.value}
            before={b.cpqlCents.value}
            format={money}
            confidence={m.cpqlCents.confidence}
            good="down"
            detail={`${m.qualified} ${m.qualified === 1 ? "consulta calificada" : "consultas calificadas"}`}
          />
          <Metric
            testId="tasa-sena"
            label="De calificada a seña"
            now={m.leadToDeposit.value}
            before={b.leadToDeposit.value}
            format={(v) => pct(v)}
            points
            confidence={m.leadToDeposit.confidence}
            good="up"
            detail={`${m.deposits} de ${m.qualified}. Las consultas de los últimos días todavía pueden señar.`}
          />
        </div>
      </div>

      {tired.length > 0 && (
        <Notice testId="aviso-fatiga">
          <strong>
            {tired.length === 1
              ? "Hay un anuncio cansado."
              : `Hay ${tired.length} anuncios cansados.`}
          </strong>{" "}
          La misma gente {tired.length === 1 ? "lo" : "los"} ve cada vez más y
          hace menos clic. Conviene preparar un reemplazo:
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {tired.map((a) => (
              <li key={a.external_id}>
                <Link
                  href={`/pauta/${a.campaign.id}?dias=${days}`}
                  className="underline underline-offset-4"
                >
                  {a.name}
                </Link>
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <Section title="Campañas" testId="campanas">
        <p className="text-sm text-muted-foreground">
          Tocá una campaña para leer sus anuncios, conjunto por conjunto.
        </p>
        {rows.length === 0 ? (
          <p className="mt-3 text-sm">No hubo gasto en este período.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {rows.map(({ c, m: x }) => (
              <li key={c.id} className="py-4" data-testid="campana">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/pauta/${c.id}?dias=${days}`}
                    className="font-medium break-words underline underline-offset-4"
                  >
                    {c.name}
                  </Link>
                  {c.status !== "ACTIVE" && c.status !== "ENABLED" && (
                    <Badge variant="outline">Apagada</Badge>
                  )}
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-5">
                  <Line label="Gasto" confidence="verified">
                    {money(x.spendCents)}
                  </Line>
                  <Line
                    label="Costo por seña"
                    confidence={
                      x.deposits ? x.costPerDepositCents.confidence : null
                    }
                  >
                    {money(x.costPerDepositCents.value)}
                  </Line>
                  <Line
                    label="ROAS real"
                    confidence={x.deposits ? x.roas.confidence : null}
                  >
                    {roas(x.roas.value)}
                  </Line>
                  <Line
                    label="Costo por calificada"
                    confidence={x.qualified ? x.cpqlCents.confidence : null}
                  >
                    {money(x.cpqlCents.value)}
                  </Line>
                  <Line
                    label="De calificada a seña"
                    confidence={x.qualified ? x.leadToDeposit.confidence : null}
                  >
                    {pct(x.leadToDeposit.value)}
                  </Line>
                </dl>
              </li>
            ))}
          </ul>
        )}
        {unknown > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            {unknown} {unknown === 1 ? "consulta llegó" : "consultas llegaron"}{" "}
            de la pauta sin decir qué anuncio: cuentan en el total, no en un
            anuncio.
          </p>
        )}
      </Section>

      <Section
        title={`Lo que dice ${platform} y lo que registró el sistema`}
        testId="plataforma-vs-sistema"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <h4 className="text-sm font-medium">{platform}</h4>
            <dl className="mt-2 space-y-2">
              <Line label="Consultas iniciadas" confidence="verified">
                {m.platformLeads}
              </Line>
              <Line label="Costo por consulta" confidence="verified">
                {money(m.cplCents)}
              </Line>
              <Line label="Compras que se atribuye" confidence="proxy">
                {m.platformConversions}
              </Line>
            </dl>
          </div>
          <div>
            <h4 className="text-sm font-medium">Full House OS</h4>
            <dl className="mt-2 space-y-2">
              <Line
                label="Consultas calificadas"
                confidence={m.cpqlCents.confidence}
              >
                {m.qualified}
              </Line>
              <Line
                label="Costo por consulta calificada"
                confidence={m.cpqlCents.confidence}
              >
                {money(m.cpqlCents.value)}
              </Line>
              <Line
                label="Señas pagadas"
                confidence={m.costPerDepositCents.confidence}
              >
                {m.deposits}
              </Line>
            </dl>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {platform} cuenta toda persona que escribe y reparte las compras con
          sus propias reglas. El sistema cuenta solo consultas con fechas y
          personas, y señas cobradas de reservas que siguen en pie.
        </p>
      </Section>

      {m.otherCurrencyDeposits > 0 && (
        <p className="text-xs text-muted-foreground">
          {m.otherCurrencyDeposits}{" "}
          {m.otherCurrencyDeposits === 1
            ? "seña es de una reserva"
            : "señas son de reservas"}{" "}
          en otra moneda que la de la cuenta: cuenta como seña y queda afuera
          del ROAS.
        </p>
      )}
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        Gasto e impresiones <ConfidenceBadge level="verified" /> según{" "}
        {platform}.
      </p>
    </section>
  );
}
