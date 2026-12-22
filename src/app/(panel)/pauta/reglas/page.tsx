// Reglas de pauta: objetivos de costo, reglas con su última revisión y lo que hicieron o habrían hecho.
import type { Metadata } from "next";
import Link from "next/link";
import { ADS_TABS } from "@/components/ads/creative-parts";
import { dec } from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import {
  ConfidenceBadge,
  type Confidence,
} from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { cash, DemoNote, PickProperty } from "@/components/revenue/parts";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  ACTIONS,
  actionText,
  Condition,
  conditionText,
  ScaleParams,
  Scope,
  targetsFrom,
  TEMPLATES,
  type Action,
} from "@/domain/ad-rules/rules";
import type { RuleSummary } from "@/integrations/ad-rules";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/dates";
import type { Currency } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  backToTestAction,
  deleteRuleAction,
  evaluateNowAction,
  goLiveAction,
  saveTargetsAction,
  toggleRuleAction,
} from "./actions";
import { RuleForm, type RuleDraft } from "./rule-form";

export const metadata: Metadata = { title: "Reglas de pauta" };
export const maxDuration = 300;

const RUNS = 30;
const plain = (cents: number | null | undefined) =>
  cents ? new Intl.NumberFormat("es-AR").format(cents / 100) : "";
const amount = (v: number) =>
  new Intl.NumberFormat("es-AR", {
    maximumFractionDigits: 2,
    useGrouping: false,
  }).format(v);

type Details = {
  value: number | null;
  limit: number;
  currency: string;
  money: boolean;
  from: string;
  to: string;
  confidence: Confidence;
  budget_from: number | null;
  budget_to: number | null;
  blocked: string | null;
};

const EMPTY: RuleDraft = {
  name: "",
  metric: "cpql",
  op: ">",
  unit: "abs",
  value: "",
  days: 7,
  every_day: false,
  level: "ad",
  campaign_id: "",
  action: "alert",
  pct: "",
  max_daily: "",
  cooldown: 24,
};

function draft(
  raw: {
    id?: string;
    name: string;
    scope: unknown;
    condition: unknown;
    action: string;
    action_params?: unknown;
    cooldown_hours?: number;
  } | null,
): RuleDraft {
  const c = Condition.safeParse(raw?.condition).data;
  const s = Scope.safeParse(raw?.scope).data;
  if (!raw || !c || !s)
    return raw ? { ...EMPTY, id: raw.id, name: raw.name } : EMPTY;
  const p = raw.action_params as
    { pct?: number; max_daily_cents?: number } | null | undefined;
  const isMoney = c.unit === "abs" && !["roas", "frequency"].includes(c.metric);
  return {
    id: raw.id,
    name: raw.name,
    metric: c.metric,
    op: c.op,
    unit: c.unit,
    value: isMoney ? plain(c.value) : amount(c.value),
    days: c.days,
    every_day: c.every_day,
    level: s.level,
    campaign_id: s.campaign_id ?? "",
    action: raw.action as Action,
    pct: p?.pct ? String(p.pct) : "",
    max_daily: plain(p?.max_daily_cents),
    cooldown: Math.max(24, raw.cooldown_hours ?? 24),
  };
}

export default async function RulesPage({
  searchParams,
}: PageProps<"/pauta/reglas">) {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Reglas de pauta" />;
  const q = await searchParams;
  const db = await createClient();
  const [{ data: prop }, { data: rules }, { data: accounts }, { data: runs }] =
    await Promise.all([
      db.from("properties").select("settings").eq("id", p.id).single(),
      db
        .from("automation_rules")
        .select("*")
        .eq("property_id", p.id)
        .order("created_at")
        .limit(100),
      db
        .from("ad_accounts")
        .select("currency, ad_campaigns(external_id, name)")
        .eq("property_id", p.id)
        .eq("platform", "meta")
        .neq("status", "disconnected")
        .order("id"),
      db
        .from("rule_runs")
        .select(
          "id, evaluated_at, target_name, action_taken, dry_run, details, automation_rules!inner(name, action, property_id)",
        )
        .eq("automation_rules.property_id", p.id)
        .eq("matched", true)
        .order("evaluated_at", { ascending: false })
        .order("id")
        .limit(RUNS),
    ]);
  const currency: Currency = accounts?.[0]?.currency === "USD" ? "USD" : "ARS";
  const money = (cents: number) => cash(cents, currency);
  const targets = targetsFrom(prop?.settings);
  const editable = canManage(ctx, p.orgId, p.id);
  const editing = rules?.find((r) => r.id === textParam(q.editar));
  const template = TEMPLATES.find((t) => t.key === textParam(q.plantilla));
  const initial = editing
    ? draft(editing)
    : template
      ? draft({ ...template, action_params: template.params, id: undefined })
      : EMPTY;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <PageHeader
          title="Reglas de pauta"
          description="Miran los números todas las horas. En modo prueba solo anotan lo que habrían hecho."
          actions={
            editable && (
              <ActionForm
                action={evaluateNowAction}
                submit="Revisar ahora"
                variant="outline"
                hidden={{ propertyId: p.id }}
                testId="revisar"
              />
            )
          }
        />
        <Tabs items={ADS_TABS} current="/pauta/reglas" />
      </div>
      {p.isDemo && (
        <DemoNote>
          Acá una regla nunca toca una cuenta, aunque esté activa.
        </DemoNote>
      )}
      <Section title="Objetivos de costo" testId="objetivos">
        <p className="mb-3 text-sm text-muted-foreground">
          Lo máximo que querés pagar por cada una. Las reglas comparan contra
          esto.
        </p>
        {editable ? (
          <ActionForm
            action={saveTargetsAction}
            submit="Guardar objetivos"
            hidden={{ propertyId: p.id }}
            testId="guardar-objetivos"
            keep
          >
            <div className="grid gap-4 sm:max-w-xl sm:grid-cols-2">
              <Field label={`Por una seña (${currency})`} htmlFor="deposit">
                <Input
                  id="deposit"
                  name="deposit"
                  inputMode="decimal"
                  defaultValue={plain(targets.depositCents)}
                />
              </Field>
              <Field
                label={`Por una consulta calificada (${currency})`}
                htmlFor="qualified"
              >
                <Input
                  id="qualified"
                  name="qualified"
                  inputMode="decimal"
                  defaultValue={plain(targets.qualifiedCents)}
                />
              </Field>
            </div>
          </ActionForm>
        ) : (
          <p className="text-sm">
            Seña: {cash(targets.depositCents, currency)}. Consulta calificada:{" "}
            {cash(targets.qualifiedCents, currency)}.
          </p>
        )}
      </Section>

      <Section title="Tus reglas" testId="reglas">
        {!rules?.length ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay reglas. Abajo tenés tres listas para usar.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rules.map((r) => {
              const c = Condition.safeParse(r.condition).data;
              const s = Scope.safeParse(r.scope).data;
              const params = ScaleParams.safeParse(r.action_params).data;
              const last = r.last_run as RuleSummary | null;
              const live = r.mode === "live";
              const mine = editable && (!live || ctx.isAgencyAdmin);
              const own = { propertyId: p.id, id: r.id };
              return (
                <li key={r.id} className="py-4" data-testid="fila-regla">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium break-words">{r.name}</span>
                    <Badge variant={live ? "default" : "outline"}>
                      {live ? "Actúa" : "Modo prueba"}
                    </Badge>
                    {!r.active && <Badge variant="secondary">Apagada</Badge>}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {c && s
                      ? `${conditionText(c, money)}, en ${s.level === "ad" ? "cada anuncio" : "cada conjunto"}${s.campaign_id ? " de una campaña" : ""}. ${ACTIONS[r.action as Action]}${
                          params
                            ? ` ${params.pct > 0 ? "+" : ""}${params.pct}%${params.max_daily_cents ? `, hasta ${money(params.max_daily_cents)} por día` : ""}`
                            : ""
                        }.`
                      : "Quedó incompleta: editala."}
                  </p>
                  <p
                    className="mt-1 text-xs text-muted-foreground"
                    data-testid="ultima"
                  >
                    {r.last_run_at && last
                      ? `Última revisión: ${formatDateTime(r.last_run_at)}. Miró ${last.looked}, cumplen ${last.matched}${last.cooling ? ` (${last.cooling} en espera)` : ""}. ${last.note ?? ""}`
                      : "Todavía no se revisó."}
                    {live &&
                      r.live_by_email &&
                      ` La activó ${r.live_by_email}.`}
                  </p>
                  {mine && (
                    <div className="mt-3 flex flex-wrap items-start gap-2">
                      <ButtonLink
                        href={`/pauta/reglas?editar=${r.id}#constructor`}
                        size="sm"
                        variant="outline"
                      >
                        Editar
                      </ButtonLink>
                      <ActionForm
                        action={toggleRuleAction}
                        submit={r.active ? "Apagar" : "Prender"}
                        size="sm"
                        variant="outline"
                        hidden={{ ...own, to: r.active ? "off" : "on" }}
                        testId="prender"
                      />
                      {live ? (
                        <ActionForm
                          action={backToTestAction}
                          submit="Volver a modo prueba"
                          size="sm"
                          variant="outline"
                          hidden={own}
                          testId="a-prueba"
                        />
                      ) : (
                        ctx.isAgencyAdmin && (
                          <ActionForm
                            action={goLiveAction}
                            submit="Que actúe"
                            size="sm"
                            variant="outline"
                            confirm={
                              r.action === "alert"
                                ? "Desde la próxima revisión va a avisar de verdad. ¿Confirmás?"
                                : "Desde la próxima revisión va a cambiar la cuenta sola, sin preguntar. ¿Confirmás?"
                            }
                            hidden={own}
                            testId="actuar"
                          />
                        )
                      )}
                      <ActionForm
                        action={deleteRuleAction}
                        submit="Borrar"
                        size="sm"
                        variant="ghost"
                        confirm="Se borra la regla con su historial. ¿Confirmás?"
                        hidden={own}
                        testId="borrar"
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      {editable && (
        <>
          <Section title="Listas para usar" testId="plantillas">
            <ul className="grid gap-3 md:grid-cols-3">
              {TEMPLATES.map((t) => (
                <li
                  key={t.key}
                  className="flex flex-col rounded-lg border border-border p-3 text-sm"
                >
                  <p className="font-medium">{t.name}</p>
                  <p className="mt-1 flex-1 text-muted-foreground">{t.why}</p>
                  <Link
                    href={`/pauta/reglas?plantilla=${t.key}#constructor`}
                    className="mt-3 underline underline-offset-4"
                  >
                    Usar esta
                  </Link>
                </li>
              ))}
            </ul>
          </Section>
          <div id="constructor" className="scroll-mt-20">
            <Section
              title={editing ? "Editar la regla" : "Nueva regla"}
              testId="constructor"
              aside={
                (editing || template) && (
                  <Link
                    href="/pauta/reglas#constructor"
                    className="text-sm underline underline-offset-4"
                  >
                    Empezar de cero
                  </Link>
                )
              }
            >
              <RuleForm
                key={editing?.id ?? template?.key ?? "nueva"}
                propertyId={p.id}
                initial={initial}
                campaigns={(accounts ?? []).flatMap((a) =>
                  a.ad_campaigns.map((c) => ({
                    id: c.external_id,
                    name: c.name,
                  })),
                )}
              />
            </Section>
          </div>
        </>
      )}

      <Section title="Qué pasó" testId="historial">
        {!runs?.length ? (
          <p className="text-sm text-muted-foreground">
            Cuando un anuncio o un conjunto cumpla una regla, queda anotado acá.
          </p>
        ) : (
          <ul className="divide-y divide-border text-sm">
            {runs.map((r) => {
              const d = r.details as unknown as Details;
              const c: Currency = d.currency === "USD" ? "USD" : "ARS";
              const show = (v: number | null) =>
                d.money ? cash(v, c) : dec(v);
              return (
                <li key={r.id} className="py-3" data-testid="corrida">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {r.action_taken === "failed"
                        ? `No se pudo: ${d.blocked}`
                        : actionText(
                            r.automation_rules.action as Action,
                            r.dry_run,
                            {
                              from: d.budget_from,
                              to: d.budget_to,
                              blocked: d.blocked,
                            },
                            (x) => cash(x, c),
                          )}
                    </span>
                    {r.dry_run && <Badge variant="outline">Prueba</Badge>}
                  </p>
                  <p className="mt-0.5 break-words">{r.target_name}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-2 text-muted-foreground">
                    <span>
                      {r.automation_rules.name}: {show(d.value)}, contra{" "}
                      {show(d.limit)}. Del {formatDate(`${d.from}T12:00:00Z`)}{" "}
                      al {formatDate(`${d.to}T12:00:00Z`)}.
                    </span>
                    <ConfidenceBadge level={d.confidence} />
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatDateTime(r.evaluated_at)}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
