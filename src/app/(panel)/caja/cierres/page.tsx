// Cierres diarios: el reporte de cada noche y el botón para hacerlo a mano si no corrió solo.
import type { Metadata } from "next";
import { ActionForm } from "@/components/desk/action-form";
import { CASH_TABS, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import type { CloseReport } from "@/domain/pms/daily-close";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { getDesk, NO_DESK, NO_MANAGE } from "@/lib/desk";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { dailyCloseAction } from "../actions";

export const metadata: Metadata = { title: "Cierres diarios" };

const EMAIL: Record<string, string> = {
  sent: "Reporte enviado por email.",
  simulated: "Email simulado: todavía no hay un dominio de envío conectado.",
  failed: "El email no salió.",
  no_recipients: "No hay dueño ni encargado con email para mandarlo.",
};

function reportItems(r: CloseReport): [string, string][] {
  return [
    [
      "Ocupación",
      r.occupancy === null
        ? "Sin datos"
        : `${Math.round(r.occupancy * 100)}% (${r.unitsSold} de ${r.unitsAvailable})`,
    ],
    [
      "Tarifa promedio",
      r.adrCents === null ? "Sin datos" : formatMoney(r.adrCents, r.currency),
    ],
    ["Alojamiento del día", formatMoney(r.roomRevenueCents, r.currency)],
    ["Llegadas", `${r.arrivals.done} de ${r.arrivals.expected}`],
    ["Salidas", `${r.departures.done} de ${r.departures.expected}`],
    [
      "Cobrado",
      r.payments
        .map((p) => `${p.method} ${formatMoney(p.cents, r.currency)}`)
        .join(", ") || "Nada",
    ],
  ];
}

export default async function CierresPage() {
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk)
    return <EmptyState title="Cierres diarios" description={NO_DESK} />;
  if (!desk.manager) return <EmptyState title="Cierres diarios" description={NO_MANAGE} />;
  const supabase = await createClient();
  const { data } = await supabase
    .from("daily_closes")
    .select("id, date, status, report, email_status")
    .eq("property_id", desk.propertyId)
    .order("date", { ascending: false })
    .limit(31);
  const closes = data ?? [];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Caja y facturación"
        description="Cada noche a las 3:00 se cierra el día anterior."
      />
      <Tabs items={CASH_TABS} current="/caja/cierres" />
      {desk.manager && (
        <ActionForm
          action={dailyCloseAction}
          submit="Hacer el cierre de ayer"
          variant="outline"
          hidden={{ propertyId: desk.propertyId }}
          className="mt-5 space-y-3"
          testId="daily-close"
          confirm="Carga la noche en las cuentas y marca a quien no vino. Hacelo con los check-in al día."
        />
      )}
      <div className="mt-5 space-y-5">
        {closes.length === 0 && (
          <EmptyState
            title="Todavía no hay cierres"
            description="El primero aparece acá cuando pase la primera noche."
          />
        )}
        {closes.map((c) => {
          const r = c.report as unknown as CloseReport;
          const title = `Cierre del ${formatDate(`${c.date}T12:00:00Z`)}`;
          if (c.status !== "done")
            return (
              <Section key={c.id} title={title}>
                <p className="text-sm">
                  {c.status === "failed"
                    ? "Se cortó antes de terminar. Volvé a hacerlo: no duplica nada."
                    : "En proceso."}
                </p>
              </Section>
            );
          return (
            <Section
              key={c.id}
              title={title}
              testId="close-report"
              aside={<ConfidenceBadge level="verified" />}
            >
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                {reportItems(r).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-muted-foreground">{k}</dt>
                    <dd className="mt-0.5 font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              {r.noShows.length > 0 && (
                <p className="mt-3 text-sm">
                  <strong>No vinieron:</strong> {r.noShows.join(", ")}
                </p>
              )}
              {r.alerts.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm">
                  {r.alerts.map((a) => (
                    <li key={a}>{a}</li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-xs text-muted-foreground">
                {EMAIL[c.email_status ?? ""]}
              </p>
            </Section>
          );
        })}
      </div>
    </div>
  );
}
