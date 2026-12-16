// Plantillas de email: las de arranque y las que guardó el hotel.
import type { Metadata } from "next";
import { Mail } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import {
  BASE_TEMPLATES,
  BLOCK_LABEL,
  blocksFrom,
  type Block,
} from "@/domain/email/content";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { deleteTemplateAction } from "../actions";
import { EMAIL_TABS } from "../data";

export const metadata: Metadata = { title: "Plantillas de email" };

const describe = (blocks: Block[]) =>
  blocks.map((b) => BLOCK_LABEL[b.type]).join(", ") || "Vacía";

export default async function TemplatesPage() {
  const ctx = await getPanelContext();
  const current = ctx.current;
  if (!current)
    return (
      <EmptyState
        icon={<Mail />}
        title="Plantillas"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const { data } = await db
    .from("email_templates")
    .select("id, name, blocks")
    .eq("property_id", current.id)
    .order("name");
  const editable = canManage(ctx, current.orgId, current.id);
  const rows = [
    ...(data ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      blocks: blocksFrom(t.blocks),
      own: true,
    })),
    ...BASE_TEMPLATES.map((t) => ({
      id: t.key,
      name: t.name,
      blocks: t.blocks,
      own: false,
    })),
  ];
  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Plantillas"
        description="Para no empezar de cero. Se guardan desde el editor de una campaña."
      />
      <Tabs items={EMAIL_TABS} current="/email/plantillas" />
      <Section title="Tus plantillas y las de arranque">
        <ul className="divide-y divide-border">
          {rows.map((t) => (
            <li
              key={t.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0"
              data-testid="plantilla"
            >
              <div className="min-w-0">
                <p className="font-medium">{t.name}</p>
                <p className="text-xs text-muted-foreground">
                  {t.own ? "" : "De arranque. "}
                  {describe(t.blocks)}
                </p>
              </div>
              {editable && (
                <div className="flex flex-wrap items-start gap-2">
                  <ButtonLink
                    href={`/email?plantilla=${t.id}`}
                    variant="outline"
                    size="sm"
                  >
                    Usar
                  </ButtonLink>
                  {t.own && (
                    <ActionForm
                      action={deleteTemplateAction}
                      submit="Borrar"
                      variant="ghost"
                      size="sm"
                      confirm="¿Borramos esta plantilla?"
                      hidden={{ propertyId: current.id, id: t.id }}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
