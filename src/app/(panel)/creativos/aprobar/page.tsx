// Para aprobar: los anuncios armados en el panel. Suben en pausa; el que gasta plata es el que alguien
// de Full House aprueba acá, y queda anotado quién fue.
import type { Metadata } from "next";
import { ShieldCheck } from "lucide-react";
import {
  CREATIVE_TABS,
  Preview,
  PublicationBadge,
} from "@/components/ads/creative-parts";
import { ActionForm } from "@/components/desk/action-form";
import { Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { PickProperty } from "@/components/revenue/parts";
import { Badge } from "@/components/ui/badge";
import { CREATIVES_BUCKET } from "@/domain/creatives/library";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { approveAdAction, discardAdAction, retryAdAction } from "../actions";

export const metadata: Metadata = { title: "Para aprobar" };
export const maxDuration = 300;

const PENDING = ["draft", "uploading", "processing", "paused", "failed"];

export default async function ApprovePage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Para aprobar" />;
  const db = await createClient();
  const { data } = await db
    .from("ad_publications")
    .select(
      "id, ad_name, headline, body, wa_message, ad_code, status, simulated, error, created_at, created_by_email, approved_at, approved_by_email, creatives(name, kind, asset_paths), ad_sets(name, ad_campaigns(name))",
    )
    .eq("property_id", p.id)
    .neq("status", "discarded")
    .order("created_at", { ascending: false })
    .limit(60);
  const all = data ?? [];
  const pending = all.filter((a) => PENDING.includes(a.status));
  const done = all.filter((a) => a.status === "active");
  const paths = pending.flatMap(
    (a) => a.creatives?.asset_paths.slice(0, 1) ?? [],
  );
  const { data: urls } = paths.length
    ? await db.storage.from(CREATIVES_BUCKET).createSignedUrls(paths, 3600)
    : { data: [] };
  const urlOf = new Map((urls ?? []).map((u) => [u.path, u.signedUrl]));
  const editable = canManage(ctx, p.orgId, p.id);
  const place = (a: (typeof all)[number]) =>
    `${a.ad_sets?.ad_campaigns?.name ?? ""} → ${a.ad_sets?.name ?? ""}`;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <PageHeader
          title="Para aprobar"
          description="Los anuncios suben en pausa. No gastan un peso hasta que Full House los aprueba acá."
        />
        <Tabs items={CREATIVE_TABS} current="/creativos/aprobar" />
      </div>
      {pending.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck />}
          title="No hay anuncios esperando"
          description="Se arman desde una pieza de la biblioteca, con su foto o video."
        />
      ) : (
        <ul className="space-y-4" data-testid="pendientes">
          {pending.map((a) => {
            const own = { propertyId: p.id, id: a.id };
            return (
              <li
                key={a.id}
                className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:grid-cols-[10rem_1fr] sm:p-5"
                data-testid="anuncio"
              >
                <Preview
                  url={urlOf.get(a.creatives?.asset_paths[0] ?? "") ?? null}
                  kind={a.creatives?.kind ?? "image"}
                  alt={a.creatives?.name ?? "Pieza"}
                  className="max-h-72 sm:max-h-none"
                  controls
                />
                <div className="min-w-0 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <PublicationBadge status={a.status} />
                    {a.simulated && <Badge variant="outline">Simulado</Badge>}
                  </div>
                  <p className="text-sm font-medium break-words">{a.ad_name}</p>
                  <p className="text-sm text-muted-foreground">{place(a)}</p>
                  <div className="rounded-lg bg-muted p-3 text-sm">
                    <p className="whitespace-pre-line">{a.body}</p>
                    <p className="mt-2 font-semibold">{a.headline}</p>
                  </div>
                  <p className="text-sm">
                    <span className="text-muted-foreground">
                      Mensaje de WhatsApp:
                    </span>{" "}
                    {a.wa_message}{" "}
                    <span className="text-muted-foreground">
                      (código {a.ad_code})
                    </span>
                  </p>
                  {a.error && (
                    <p
                      role="alert"
                      className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm"
                    >
                      {a.error}.
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Lo armó {a.created_by_email ?? "el equipo"} el{" "}
                    {formatDateTime(a.created_at)}
                  </p>
                  {editable && (
                    <div className="flex flex-wrap items-start gap-2">
                      {a.status === "paused" ? (
                        ctx.isAgencyAdmin ? (
                          <ActionForm
                            action={approveAdAction}
                            submit="Aprobar y activar"
                            confirm="Desde que lo activás, el anuncio empieza a gastar. ¿Confirmás?"
                            hidden={own}
                            testId="aprobar"
                          />
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            Lo activa Full House.
                          </p>
                        )
                      ) : (
                        <ActionForm
                          action={retryAdAction}
                          submit={
                            a.status === "processing"
                              ? "Ver si ya está"
                              : "Subir de nuevo"
                          }
                          variant="outline"
                          hidden={own}
                          testId="reintentar"
                        />
                      )}
                      <ActionForm
                        action={discardAdAction}
                        submit="Descartar"
                        variant="ghost"
                        hidden={own}
                        testId="descartar"
                      />
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {done.length > 0 && (
        <Section title="Aprobados" testId="aprobados">
          <ul className="divide-y divide-border text-sm">
            {done.map((a) => (
              <li key={a.id} className="py-3">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 font-medium break-words">
                    {a.ad_name}
                  </span>
                  {a.simulated && <Badge variant="outline">Simulado</Badge>}
                </p>
                <p className="mt-1 text-muted-foreground">
                  Lo aprobó {a.approved_by_email} el{" "}
                  {a.approved_at && formatDateTime(a.approved_at)}. {place(a)}
                </p>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
