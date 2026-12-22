// Una pieza: su archivo, el brief segundo a segundo, los cinco textos, cuánto rindió y el armado del
// anuncio.
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  CREATIVE_TABS,
  Preview,
  PublicationBadge,
  StatusBadge,
} from "@/components/ads/creative-parts";
import { Line, pct, roas } from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Fold, Section, Tabs } from "@/components/desk/parts";
import { PageHeader } from "@/components/panel/page-header";
import { cash } from "@/components/revenue/parts";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import {
  copiesFrom,
  LEVERS,
  PARTS,
  SavedBrief,
  type Lever,
} from "@/ai/creative/brief";
import {
  CREATIVES_BUCKET,
  DEFAULT_WA,
  FORMATS,
  type Format,
} from "@/domain/creatives/library";
import { loadAdRows } from "@/domain/creatives/load";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { archiveCreativeAction, saveCreativeAction } from "../actions";
import { UploadForm } from "../upload-form";
import { AdForm } from "./ad-form";

export const metadata: Metadata = { title: "Pieza" };
export const maxDuration = 300;

export default async function CreativePage({
  params,
}: PageProps<"/creativos/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await getPanelContext();
  const p = ctx.current;
  const db = await createClient();
  const { data: c } = await db
    .from("creatives")
    .select("*, personas(name)")
    .eq("id", id)
    .maybeSingle();
  if (!c || !p || c.property_id !== p.id) notFound();
  const [{ data: personas }, { data: sets }, { data: pubs }, ads] =
    await Promise.all([
      db
        .from("personas")
        .select("id, name")
        .eq("property_id", p.id)
        .order("name")
        .limit(50),
      db
        .from("ad_sets")
        .select(
          "id, name, status, ad_campaigns!inner(name, ad_accounts!inner(property_id, platform))",
        )
        .eq("ad_campaigns.ad_accounts.property_id", p.id)
        .eq("ad_campaigns.ad_accounts.platform", "meta")
        .in("status", ["ACTIVE", "PAUSED", "CAMPAIGN_PAUSED"])
        .order("name")
        .limit(200),
      db
        .from("ad_publications")
        .select("id, ad_name, status")
        .eq("creative_id", c.id)
        .neq("status", "discarded")
        .order("created_at", { ascending: false })
        .limit(20),
      loadAdRows(db, p.id, toLocalDateString(new Date())),
    ]);
  const path = c.asset_paths[0];
  const signed = path
    ? await db.storage.from(CREATIVES_BUCKET).createSignedUrl(path, 3600)
    : null;
  const brief = SavedBrief.safeParse(c.brief).data ?? null;
  const copies = copiesFrom(c.copy_variants);
  const label = (l: string | null) => LEVERS[l as Lever] ?? "Texto";
  const mine = ads.rows.filter((a) => a.creativeId === c.id);
  const editable = canManage(ctx, p.orgId, p.id);
  const own = { propertyId: p.id, id: c.id };
  const archived = c.status === "archived";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <PageHeader
          title={c.name}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <StatusBadge status={c.status} />
              {FORMATS[c.format as Format] ?? "Sin formato"} ·{" "}
              {c.personas?.name ?? "Para todos"}
              {c.angle && ` · ${c.angle}`}
            </span>
          }
        />
        <Tabs items={CREATIVE_TABS} current="/creativos" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <div className="min-w-0 space-y-4">
          <Preview
            url={signed?.data?.signedUrl ?? null}
            kind={c.kind}
            alt={c.name}
            className={path ? undefined : "aspect-video"}
            controls
          />
          {editable && !archived && c.status !== "published" && (
            <Fold
              title={path ? "Cambiar el archivo" : "Subir la pieza terminada"}
              testId="subir"
              open={!path}
            >
              <UploadForm propertyId={p.id} creativeId={c.id} />
            </Fold>
          )}
          {editable && (
            <Fold title="Editar datos" testId="editar">
              <ActionForm
                action={saveCreativeAction}
                submit="Guardar"
                hidden={own}
                testId="datos"
                keep
              >
                <Field label="Nombre" htmlFor="name">
                  <Input
                    id="name"
                    name="name"
                    defaultValue={c.name}
                    maxLength={80}
                  />
                </Field>
                <Field label="Ángulo" htmlFor="angle">
                  <Input
                    id="angle"
                    name="angle"
                    defaultValue={c.angle ?? ""}
                    maxLength={60}
                  />
                </Field>
                <Field label="Para quién" htmlFor="personaId">
                  <NativeSelect
                    id="personaId"
                    name="personaId"
                    className="w-full"
                    defaultValue={c.persona_id ?? ""}
                  >
                    <option value="">Para todos</option>
                    {personas?.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </ActionForm>
              <ActionForm
                action={archiveCreativeAction}
                submit={archived ? "Sacar del archivo" : "Archivar"}
                hidden={own}
                variant="ghost"
                className="mt-3"
                testId="archivar"
              />
            </Fold>
          )}
        </div>
        <div className="min-w-0 space-y-6">
          {brief && (brief.scenes.length > 0 || brief.composition) && (
            <Section title="Brief" testId="brief">
              <p className="text-sm">
                <strong>Gancho:</strong> {brief.hook}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{brief.why}</p>
              {brief.scenes.length > 0 && (
                <ol className="mt-4 divide-y divide-border">
                  {brief.scenes.map((s) => (
                    <li
                      key={s.from}
                      className="grid gap-x-4 gap-y-1 py-3 text-sm sm:grid-cols-[7rem_1fr]"
                      data-testid="escena"
                    >
                      <p>
                        <span className="font-medium tabular-nums">
                          {s.from} a {s.to} s
                        </span>
                        <span className="ml-2 text-xs text-muted-foreground sm:ml-0 sm:block">
                          {PARTS[s.part]}
                        </span>
                      </p>
                      <div className="space-y-1">
                        <p>{s.shot}</p>
                        {s.screen && (
                          <p>
                            <span className="text-muted-foreground">
                              En pantalla:
                            </span>{" "}
                            {s.screen}
                          </p>
                        )}
                        {s.voice && (
                          <p>
                            <span className="text-muted-foreground">Voz:</span>{" "}
                            {s.voice}
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
              {brief.composition && (
                <dl
                  className="mt-4 space-y-3 text-sm"
                  data-testid="composicion"
                >
                  {(
                    [
                      ["Qué se ve", brief.composition.scene],
                      ["Qué mira primero el ojo", brief.composition.focus],
                      ["Luz", brief.composition.light],
                      [
                        "Texto sobre la foto",
                        brief.composition.text_on_image || "Ninguno",
                      ],
                      [
                        "Que no aparezca",
                        brief.composition.avoid || "Nada en especial",
                      ],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="mt-0.5">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </Section>
          )}
          {copies.length > 0 && (
            <Section title="Textos para el anuncio" testId="textos">
              <ul className="space-y-3">
                {copies.map((x) => (
                  <li
                    key={x.headline}
                    className="rounded-lg border border-border p-3 text-sm"
                    data-testid="texto"
                  >
                    <p className="text-xs text-muted-foreground">
                      {label(x.lever)}
                    </p>
                    <p className="mt-1 font-semibold">{x.headline}</p>
                    <p className="mt-1 whitespace-pre-line">{x.body}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {mine.some((a) => a.metrics.spendCents > 0) && (
            <Section title="Cuánto rindió" testId="rendimiento">
              <ul className="space-y-4">
                {mine
                  .filter((a) => a.metrics.spendCents > 0)
                  .map((a) => {
                    const m = a.metrics;
                    return (
                      <li key={a.adId}>
                        <p className="text-sm font-medium break-words">
                          {a.name}
                        </p>
                        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
                          <Line label="Gasto" confidence="verified">
                            {cash(m.spendCents, ads.currency)}
                          </Line>
                          <Line
                            label="Costo por seña"
                            confidence={
                              m.deposits
                                ? m.costPerDepositCents.confidence
                                : null
                            }
                          >
                            {cash(m.costPerDepositCents.value, ads.currency)}
                          </Line>
                          <Line
                            label="Costo por calificada"
                            confidence={
                              m.qualified ? m.cpqlCents.confidence : null
                            }
                          >
                            {cash(m.cpqlCents.value, ads.currency)}
                          </Line>
                          <Line
                            label="ROAS real"
                            confidence={m.deposits ? m.roas.confidence : null}
                          >
                            {roas(m.roas.value)}
                          </Line>
                          <Line label="CTR saliente" confidence="verified">
                            {pct(m.outboundCtr, 2)}
                          </Line>
                          {m.hookRate !== null && (
                            <Line label="Hook rate" confidence="verified">
                              {pct(m.hookRate)}
                            </Line>
                          )}
                        </dl>
                      </li>
                    );
                  })}
              </ul>
              <p className="mt-3 text-xs text-muted-foreground">Último año.</p>
            </Section>
          )}
          {!!pubs?.length && (
            <Section
              title="Anuncios con esta pieza"
              testId="anuncios"
              aside={
                <ButtonLink
                  href="/creativos/aprobar"
                  size="sm"
                  variant="outline"
                >
                  Ir a Para aprobar
                </ButtonLink>
              }
            >
              <ul className="space-y-2 text-sm">
                {pubs.map((x) => (
                  <li key={x.id} className="flex flex-wrap items-center gap-2">
                    <PublicationBadge status={x.status} />
                    <span className="min-w-0 break-words">{x.ad_name}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {editable && !archived && (
            <Section title="Armar el anuncio" testId="armar">
              {!path ? (
                <p className="text-sm text-muted-foreground">
                  Primero subí la foto o el video de esta pieza.
                </p>
              ) : !sets?.length ? (
                <p className="text-sm text-muted-foreground">
                  No hay conjuntos de Meta en este alojamiento. Se crean en el
                  Administrador de anuncios y aparecen al actualizar Pauta.
                </p>
              ) : (
                <AdForm
                  propertyId={p.id}
                  creativeId={c.id}
                  sets={sets.map((s) => ({
                    id: s.id,
                    name: s.name,
                    campaign: s.ad_campaigns.name,
                  }))}
                  copies={copies.map((x) => ({ ...x, label: label(x.lever) }))}
                  waMessage={c.wa_message ?? DEFAULT_WA}
                />
              )}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
