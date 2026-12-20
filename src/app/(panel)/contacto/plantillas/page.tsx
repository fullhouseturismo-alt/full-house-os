// Plantillas de WhatsApp del alojamiento, listas para mandar a Meta: categoría (servicio o
// marketing), texto, variables con su ejemplo y estado. Antes de mandar se revisan las reglas que
// hacen que Meta las rechace. El estado "aprobada" lo pone Meta, nunca el panel.
import type { Metadata } from "next";
import { Bell } from "lucide-react";
import { ActionForm } from "@/components/desk/action-form";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Badge } from "@/components/ui/badge";
import { templateProblems, withExamples } from "@/domain/journeys/templates";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { OnlyManagers } from "../../email/parts";
import { submitTemplatesAction } from "../actions";
import { CONTACT_TABS, loadTemplates } from "../data";

export const metadata: Metadata = { title: "Plantillas de WhatsApp" };

const STATUS: Record<string, string> = {
  draft: "Borrador",
  pending: "En revisión de Meta",
  approved: "Aprobada por Meta",
  rejected: "Rechazada por Meta",
};
const CATEGORY: Record<string, string> = {
  utility: "Servicio",
  marketing: "Marketing",
};

export default async function TemplatesPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return <EmptyState icon={<Bell />} title="Plantillas de WhatsApp" description="Elegí un alojamiento." />;
  const db = await createClient();
  const templates = await loadTemplates(db, current.id, current.orgId);
  const editable = canManage(ctx, current.orgId, current.id);
  const toSend = templates.filter((t) => t.status === "draft" || t.status === "rejected").length;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Plantillas de WhatsApp"
        description="Los mensajes que se mandan cuando la charla está cerrada. Meta los aprueba uno por uno y cobra distinto según la categoría."
      />
      <Tabs items={CONTACT_TABS} current="/contacto/plantillas" />
      <Section title="Mandar a Meta" testId="mandar-meta">
        <p className="mb-3 text-sm text-muted-foreground">
          Las de servicio (confirmación, check-in, cómo llegar) cuestan menos y no necesitan permiso
          de marketing. Si una tiene palabras de venta, Meta la cobra como marketing. Mientras no
          esté conectada la app de WhatsApp, el envío es simulado.
        </p>
        {editable ? (
          <ActionForm
            action={submitTemplatesAction}
            submit={toSend ? `Mandar ${toSend === 1 ? "1 plantilla" : `${toSend} plantillas`} a Meta` : "Mandar a Meta"}
            hidden={{ propertyId: current.id }}
            testId="mandar-plantillas"
          />
        ) : (
          <OnlyManagers />
        )}
      </Section>
      <Section title="Plantillas" testId="plantillas">
        <ul className="space-y-3">
          {templates.map((t) => {
            const problems = templateProblems(t);
            const simulated = t.meta_template_id?.startsWith("simulado-");
            return (
              <li key={t.id} className="rounded-lg border p-3" data-testid={`plantilla-${t.name}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-sm break-all">{t.name}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">{CATEGORY[t.category] ?? t.category}</Badge>
                    <Badge variant={t.status === "approved" ? "default" : "secondary"}>
                      {STATUS[t.status] ?? t.status}
                      {simulated ? " (simulado)" : ""}
                    </Badge>
                  </div>
                </div>
                <p className="mt-2 rounded-md bg-muted p-2 text-sm whitespace-pre-wrap" data-testid="texto-plantilla">
                  {withExamples(t.body, t.examples)}
                </p>
                {t.variables.length > 0 && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Variables:{" "}
                    {t.variables.map((v, i) => `{{${i + 1}}} ${v} (ej.: ${t.examples[i] ?? "falta"})`).join(" · ")}
                  </p>
                )}
                {t.submitted_at && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Enviada el {formatDateTime(t.submitted_at)}.
                  </p>
                )}
                {t.rejected_reason && (
                  <p className="mt-1 text-sm text-destructive">Motivo de Meta: {t.rejected_reason}</p>
                )}
                {problems.length > 0 && (
                  <ul className="mt-1 list-disc pl-5 text-sm text-destructive" data-testid="problemas">
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </Section>
    </div>
  );
}
