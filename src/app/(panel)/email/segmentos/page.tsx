// Segmentos: grupos de huéspedes que se arman con condiciones y se calculan en el momento.
import type { Metadata } from "next";
import { Mail } from "lucide-react";
import { ActionForm } from "@/components/desk/action-form";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient, createServiceReader } from "@/lib/supabase/server";
import { deleteSegmentAction } from "../actions";
import {
  EMAIL_TABS,
  loadPersonas,
  loadSegments,
  segmentSummary,
  type SegmentSummary,
} from "../data";
import { OnlyManagers } from "../parts";
import { SegmentBuilder } from "./builder";

export const metadata: Metadata = { title: "Segmentos" };

function unreachable(n: SegmentSummary): string {
  const parts = [
    n.no_consent && `${n.no_consent} no aceptaron recibir emails`,
    n.suppressed && `${n.suppressed} se dieron de baja o su casilla rebota`,
    n.no_email && `${n.no_email} no tienen email`,
  ].filter(Boolean);
  return parts.length ? `Del resto, ${parts.join(", ")}.` : "";
}

export default async function SegmentsPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Mail />}
        title="Segmentos"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const [segments, personas, service] = await Promise.all([
    loadSegments(db, current.id),
    loadPersonas(db, current.id),
    createServiceReader(),
  ]);
  const counts = await Promise.all(
    segments.map((s) =>
      s.rules ? segmentSummary(service, current.id, s.rules) : null,
    ),
  );
  const editable = canManage(ctx, current.orgId, current.id);
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Segmentos"
        description="A quién le escribís. Se calculan en el momento, así siempre están al día."
      />
      <Tabs items={EMAIL_TABS} current="/email/segmentos" />
      <Section title="Nuevo segmento" testId="nuevo-segmento">
        {editable ? (
          <SegmentBuilder propertyId={current.id} personas={personas} />
        ) : (
          <OnlyManagers />
        )}
      </Section>
      <Section title="Tus segmentos">
        {segments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no hay. Armá el primero acá arriba.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {segments.map((s, i) => {
              const n = counts[i];
              return (
                <li
                  key={s.id}
                  className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0"
                  data-testid="segmento"
                >
                  <div className="min-w-0 flex-1 basis-64 text-sm">
                    <p className="font-medium">{s.name}</p>
                    <p className="text-muted-foreground">{s.text}</p>
                    {n && (
                      <p className="mt-1">
                        Son {n.total}. Se les puede escribir a{" "}
                        <strong>{n.reachable}</strong>.{" "}
                        <span className="text-muted-foreground">
                          {unreachable(n)}
                        </span>
                      </p>
                    )}
                  </div>
                  {editable && (
                    <ActionForm
                      action={deleteSegmentAction}
                      submit="Borrar"
                      variant="ghost"
                      size="sm"
                      confirm="¿Borramos este segmento?"
                      hidden={{ propertyId: current.id, id: s.id }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Section>
    </div>
  );
}
