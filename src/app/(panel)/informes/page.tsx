// Informe semanal: la versión para el dueño y la técnica, con sus números etiquetados y los anteriores.
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  DemoNote,
  NoFinance,
  PickProperty,
  REPORT_TABS,
} from "@/components/revenue/parts";
import { Input } from "@/components/ui/input";
import { ReportFacts, ReportText } from "@/domain/revenue/report";
import { periodText, reportEmails } from "@/integrations/weekly-report";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";
import { generateReportAction, saveRecipientsAction } from "./actions";

export const metadata: Metadata = { title: "Informes" };
export const maxDuration = 300;

const EMAIL: Record<string, string> = {
  sent: "Mandado por email",
  simulated: "Email simulado: no salió",
  failed: "El email no salió",
  no_address: "Sin email cargado",
};
const WHATSAPP: Record<string, string> = {
  sent: "Avisado por WhatsApp",
  simulated: "WhatsApp simulado: no salió",
  no_phone: "Sin teléfono del encargado",
};

export default async function ReportsPage({
  searchParams,
}: PageProps<"/informes">) {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Informes" />;
  if (!(await canSeeFinance(ctx, p))) return <NoFinance title="Informes" />;
  const params = await searchParams;
  const technical = textParam(params.version) === "tecnica";
  const asked = textParam(params.informe);
  const db = await createClient();
  const [{ data: reports }, { data: property }] = await Promise.all([
    db
      .from("reports")
      .select(
        "id, period_from, period_to, facts, owner_text, technical_text, email_status, whatsapp_status, updated_at",
      )
      .eq("property_id", p.id)
      .order("period_from", { ascending: false })
      .limit(26),
    db.from("properties").select("settings").eq("id", p.id).single(),
  ]);
  const list = reports ?? [];
  const r = list.find((x) => x.id === asked) ?? list[0];
  const facts = r
    ? ReportFacts.parse(r.facts).facts.filter(
        (f) => technical || f.audience === "owner",
      )
    : [];
  const text = r
    ? ReportText.parse(technical ? r.technical_text : r.owner_text)
    : null;
  const link = (id: string, tech: boolean) =>
    `/informes?informe=${id}${tech ? "&version=tecnica" : ""}`;
  const own = { propertyId: p.id };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Informes"
        description="Cada lunes a las 8.30, cómo fue la semana y qué hacer."
      />
      <Tabs items={REPORT_TABS} current="/informes" />
      {p.isDemo && (
        <DemoNote>
          El informe cuenta la última semana con movimiento de la demo y no se
          manda de verdad.
        </DemoNote>
      )}

      <ActionForm
        action={generateReportAction}
        submit={r ? "Generar de nuevo" : "Generar ahora"}
        hidden={own}
        variant={r ? "outline" : "default"}
        testId="generar"
      />

      {!r || !text ? (
        <p className="text-sm text-muted-foreground" data-testid="sin-informes">
          Todavía no hay informes. El primero sale el lunes, o generalo ahora.
        </p>
      ) : (
        <article
          className="rounded-xl border border-border bg-card p-4 sm:p-6"
          data-testid="informe"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Semana {periodText(r.period_from, r.period_to)}
            </p>
            <nav
              aria-label="Versión"
              className="flex gap-1 rounded-lg border border-border p-1 text-sm"
            >
              {[false, true].map((t) => (
                <Link
                  key={String(t)}
                  href={link(r.id, t)}
                  aria-current={t === technical ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1",
                    t === technical
                      ? "bg-foreground text-background"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {t ? "Técnica" : "Para el dueño"}
                </Link>
              ))}
            </nav>
          </div>
          <h2
            className="mt-3 font-heading text-2xl font-semibold"
            data-testid="informe-titulo"
          >
            {text.title}
          </h2>
          <p className="mt-2">{text.summary}</p>
          <dl
            className="mt-5 grid gap-x-8 sm:grid-cols-2"
            data-testid="informe-datos"
          >
            {facts.map((f) => (
              <div
                key={f.key}
                className="flex items-start justify-between gap-3 border-t border-border py-2.5 text-sm"
              >
                <dt className="min-w-0">
                  {f.label}
                  <span className="mt-1 block">
                    <ConfidenceBadge level={f.confidence} />
                  </span>
                </dt>
                <dd className="text-right tabular-nums">
                  <strong className="whitespace-nowrap">{f.value}</strong>
                  {f.before && (
                    <span className="block text-xs whitespace-nowrap text-muted-foreground">
                      antes {f.before}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <ul className="mt-5 list-disc space-y-2 pl-5 text-sm">
            {text.points.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
          {text.todo.length > 0 && (
            <>
              <h3 className="mt-6 font-heading text-lg font-semibold">
                Para hacer esta semana
              </h3>
              <ol
                className="mt-2 list-decimal space-y-2 pl-5 text-sm"
                data-testid="informe-tareas"
              >
                {text.todo.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ol>
            </>
          )}
          <p
            className="mt-6 border-t border-border pt-3 text-xs text-muted-foreground"
            data-testid="informe-envio"
          >
            {[
              r.email_status && EMAIL[r.email_status],
              r.whatsapp_status && WHATSAPP[r.whatsapp_status],
            ]
              .filter(Boolean)
              .join(". ")}
            {r.email_status ? ". " : ""}Generado {formatDateTime(r.updated_at)}.
          </p>
        </article>
      )}

      {list.length > 1 && (
        <Section title="Anteriores" testId="anteriores">
          <ul className="divide-y divide-border text-sm">
            {list
              .filter((x) => x.id !== r?.id)
              .map((x) => (
                <li key={x.id} className="py-2.5">
                  <Link
                    href={link(x.id, technical)}
                    className="underline underline-offset-4"
                  >
                    Semana {periodText(x.period_from, x.period_to)}
                  </Link>
                </li>
              ))}
          </ul>
        </Section>
      )}

      <Section title="A quién le llega" testId="destinatarios">
        <ActionForm
          action={saveRecipientsAction}
          submit="Guardar"
          hidden={own}
          keep
          testId="form-destinatarios"
        >
          <Field
            label="Emails, separados por coma"
            htmlFor="emails"
            hint="El aviso por WhatsApp va al teléfono del encargado, que se carga en Asistente."
          >
            <Input
              id="emails"
              name="emails"
              defaultValue={reportEmails(property?.settings).join(", ")}
              placeholder="duenio@tuhotel.com"
            />
          </Field>
        </ActionForm>
      </Section>
    </div>
  );
}
