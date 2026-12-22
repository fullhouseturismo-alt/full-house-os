// Pedir un brief: para quién es, en qué formato y qué se quiere mostrar.
import type { Metadata } from "next";
import { CREATIVE_TABS } from "@/components/ads/creative-parts";
import { ButtonLink } from "@/components/button-link";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { PickProperty } from "@/components/revenue/parts";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { BriefForm } from "./brief-form";

export const metadata: Metadata = { title: "Pedir un brief" };
export const maxDuration = 300;

export default async function NewBriefPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Pedir un brief" />;
  const db = await createClient();
  const { data: personas } = await db
    .from("personas")
    .select("id, name, description")
    .eq("property_id", p.id)
    .order("size", { ascending: false })
    .order("name")
    .limit(50);
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <PageHeader
          title="Pedir un brief"
          description="Un brief es la hoja que dice qué filmar o fotografiar. Sale con cinco textos y el mensaje de WhatsApp."
        />
        <Tabs items={CREATIVE_TABS} current="/creativos/nuevo" />
      </div>
      {!canManage(ctx, p.orgId, p.id) ? (
        <EmptyState
          title="Los briefs los pide el dueño o el encargado"
          description="Vos podés ver los que ya están en la biblioteca."
        />
      ) : !personas?.length ? (
        <EmptyState
          title="Faltan los tipos de huésped"
          description="El brief se arma para un tipo de huésped. Primero hay que calcularlos."
          action={
            <ButtonLink href="/informes/huespedes">
              Ir a Tipos de huésped
            </ButtonLink>
          }
        />
      ) : (
        <Section title="Qué necesitás">
          <BriefForm propertyId={p.id} personas={personas} />
        </Section>
      )}
      <p className="text-sm text-muted-foreground">
        Usa lo que tus huéspedes valoraron en las encuestas, los extras del
        catálogo y los anuncios que ganaron en su conjunto. No inventa precios
        ni servicios y nunca ofrece descuentos.
      </p>
    </div>
  );
}
