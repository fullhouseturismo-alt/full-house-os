// Centro de avisos: lo que se fue de rango y dónde se resuelve. Se calcula al abrir la pantalla; lo que
// se arregla desaparece solo.
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Section } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { DemoNote, NoFinance, PickProperty } from "@/components/revenue/parts";
import { Badge } from "@/components/ui/badge";
import { loadAlerts } from "@/domain/alerts/load";
import { ALERT_LABEL } from "@/domain/alerts/rules";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { snoozeAction } from "./actions";

export const metadata: Metadata = { title: "Avisos" };

const WATCHED = [
  "Consultas que esperan más de una hora o respuestas lentas",
  "Huéspedes que la están pasando mal según el pulso",
  "Links de pago con más de 24 horas sin pagar",
  "Pauta que se encareció y anuncios gastados",
  "Reglas de pauta que se cumplieron, sin contar las de modo prueba",
  "Presupuesto de inteligencia artificial o WhatsApp al 80%",
  "Portales que dejaron de sincronizar",
  "Fechas en las que dos o más huéspedes mostraron un precio más bajo en Booking",
];

export default async function AlertsPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Avisos" />;
  if (!(await canSeeFinance(ctx, p))) return <NoFinance title="Avisos" />;
  const { active, snoozed } = await loadAlerts(await createClient(), p.id);
  const own = { propertyId: p.id };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Avisos"
        description="Lo que se salió de lugar y dónde se arregla. Cuando se resuelve, el aviso se va solo."
      />
      {p.isDemo && <DemoNote />}
      {active.length === 0 ? (
        <Section title="Todo en orden" testId="sin-avisos">
          <p className="text-sm text-muted-foreground">
            No hay nada fuera de lugar en {p.name}.
          </p>
        </Section>
      ) : (
        <ul className="space-y-3" data-testid="avisos">
          {active.map((a) => (
            <li
              key={a.key}
              className="rounded-xl border border-border bg-card p-4 sm:p-5"
              data-testid="aviso"
              data-kind={a.kind}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={a.severity === "high" ? "destructive" : "secondary"}
                >
                  {a.severity === "high" ? "Urgente" : "Para revisar"}
                </Badge>
                <span className="text-xs text-muted-foreground">
                  {ALERT_LABEL[a.kind]}
                </span>
                <ConfidenceBadge level={a.confidence} className="ml-auto" />
              </div>
              <h2 className="mt-2 font-medium">{a.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{a.text}</p>
              <div className="mt-3 flex flex-wrap items-start gap-2">
                <ButtonLink size="sm" href={a.action.href}>
                  {a.action.label}
                </ButtonLink>
                <ActionForm
                  action={snoozeAction}
                  submit="Silenciar una semana"
                  hidden={{ ...own, key: a.key }}
                  variant="ghost"
                  size="sm"
                  testId="silenciar"
                />
              </div>
            </li>
          ))}
        </ul>
      )}
      {snoozed.length > 0 && (
        <Section title="Silenciados" testId="silenciados">
          <ul className="divide-y divide-border text-sm">
            {snoozed.map((a) => (
              <li
                key={a.key}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              >
                <span>
                  {a.title}, hasta el {formatDate(a.until)}
                </span>
                <ActionForm
                  action={snoozeAction}
                  submit="Volver a mostrar"
                  hidden={{ ...own, key: a.key, off: "1" }}
                  variant="ghost"
                  size="sm"
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Qué se revisa" testId="que-se-revisa">
        <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
          {WATCHED.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-muted-foreground">
          Lo urgente también le llega por WhatsApp al encargado, una sola vez.
        </p>
      </Section>
    </div>
  );
}
