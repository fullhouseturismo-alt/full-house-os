// Biblioteca de creativos: cada foto y video del alojamiento, para quién es, qué idea tiene y cuánto
// rindió. Los números de piezas de conjuntos distintos no se comparan entre sí.
import type { Metadata } from "next";
import { Clapperboard } from "lucide-react";
import Link from "next/link";
import {
  CREATIVE_TABS,
  Preview,
  StatusBadge,
} from "@/components/ads/creative-parts";
import { Line, NONE } from "@/components/ads/parts";
import { ButtonLink } from "@/components/button-link";
import { Field, Fold, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { DemoNote, PickProperty } from "@/components/revenue/parts";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import {
  CREATIVES_BUCKET,
  FORMATS,
  isStatus,
  STATUS,
  type Format,
} from "@/domain/creatives/library";
import { loadAdRows } from "@/domain/creatives/load";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Creativos" };
const SHOWN = 60;

export default async function CreativesPage({
  searchParams,
}: PageProps<"/creativos">) {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Creativos" />;
  const q = await searchParams;
  const status = textParam(q.estado);
  const persona = textParam(q.para);
  const format = textParam(q.formato);
  const db = await createClient();
  let list = db
    .from("creatives")
    .select(
      "id, name, kind, format, angle, status, asset_paths, persona_id, personas(name)",
      { count: "exact" },
    )
    .eq("property_id", p.id)
    .order("created_at", { ascending: false })
    .order("id")
    .limit(SHOWN);
  list = isStatus(status)
    ? list.eq("status", status)
    : list.neq("status", "archived");
  if (/^[0-9a-f-]{36}$/i.test(persona)) list = list.eq("persona_id", persona);
  if (Object.hasOwn(FORMATS, format)) list = list.eq("format", format);
  const [{ data, count }, { data: personas }, ads] = await Promise.all([
    list,
    db
      .from("personas")
      .select("id, name")
      .eq("property_id", p.id)
      .order("name")
      .limit(50),
    loadAdRows(db, p.id, toLocalDateString(new Date())),
  ]);
  const rows = data ?? [];
  const paths = rows.flatMap((c) => c.asset_paths.slice(0, 1));
  const { data: urls } = paths.length
    ? await db.storage.from(CREATIVES_BUCKET).createSignedUrls(paths, 3600)
    : { data: [] };
  const urlOf = new Map((urls ?? []).map((u) => [u.path, u.signedUrl]));
  const byCreative = Map.groupBy(ads.rows, (a) => a.creativeId);
  const editable = canManage(ctx, p.orgId, p.id);
  const filtered = Boolean(status || persona || format);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <PageHeader
          title="Creativos"
          description="Las fotos y los videos de tus anuncios, para quién es cada uno y cuánto rindió."
          actions={
            editable && (
              <ButtonLink href="/creativos/nuevo">Pedir un brief</ButtonLink>
            )
          }
        />
        <Tabs items={CREATIVE_TABS} current="/creativos" />
      </div>
      {p.isDemo && (
        <DemoNote>
          Las piezas que ya estaban publicadas son de ejemplo y no tienen
          archivo.
        </DemoNote>
      )}
      {editable && (
        <Fold title="Subir una foto o un video" testId="subir">
          <UploadForm propertyId={p.id} personas={personas ?? []} />
        </Fold>
      )}
      <form
        className="grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap"
        data-testid="filtros"
      >
        <Field label="Estado" htmlFor="estado">
          <NativeSelect
            id="estado"
            name="estado"
            defaultValue={status}
            className="w-full"
          >
            <option value="">Todas</option>
            {Object.entries(STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Formato" htmlFor="formato">
          <NativeSelect
            id="formato"
            name="formato"
            defaultValue={format}
            className="w-full"
          >
            <option value="">Todos</option>
            {Object.entries(FORMATS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <div className="col-span-2 sm:col-span-1">
          <Field label="Para quién" htmlFor="para">
            <NativeSelect
              id="para"
              name="para"
              defaultValue={persona}
              className="w-full"
            >
              <option value="">Todos</option>
              {personas?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
        <div className="col-span-2 flex gap-2 sm:col-span-1">
          <Button type="submit" variant="outline">
            Filtrar
          </Button>
          {filtered && (
            <ButtonLink href="/creativos" variant="ghost">
              Ver todas
            </ButtonLink>
          )}
        </div>
      </form>
      {rows.length === 0 ? (
        <EmptyState
          icon={<Clapperboard />}
          title={
            filtered
              ? "Ninguna pieza cumple esos filtros"
              : "La biblioteca está vacía"
          }
          description={
            filtered
              ? "Probá con otra combinación."
              : "Subí una foto o un video, o pedí un brief para arrancar con una idea."
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map((c) => {
            const mine = byCreative.get(c.id) ?? [];
            const sum = (f: (m: (typeof mine)[number]["metrics"]) => number) =>
              mine.reduce((n, a) => n + f(a.metrics), 0);
            const spend = sum((m) => m.spendCents);
            const deposits = sum((m) => m.deposits);
            const qualified = sum((m) => m.qualified);
            return (
              <li
                key={c.id}
                className="flex min-w-0 flex-col rounded-xl border border-border bg-card p-4"
                data-testid="pieza"
              >
                <Preview
                  url={urlOf.get(c.asset_paths[0] ?? "") ?? null}
                  kind={c.kind}
                  alt={c.name}
                  className="aspect-video"
                />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <StatusBadge status={c.status} />
                  <span className="text-xs text-muted-foreground">
                    {FORMATS[c.format as Format] ?? "Sin formato"}
                  </span>
                </div>
                <Link
                  href={`/creativos/${c.id}`}
                  className="mt-2 font-medium break-words underline underline-offset-4"
                >
                  {c.name}
                </Link>
                <p className="mt-1 text-sm text-muted-foreground">
                  {[c.personas?.name ?? "Para todos", c.angle]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                {spend > 0 ? (
                  <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
                    <Line label="Gasto" confidence="verified">
                      {formatMoney(spend, ads.currency, { cents: "never" })}
                    </Line>
                    <Line label="Consultas y señas">
                      {qualified} y {deposits}
                    </Line>
                  </dl>
                ) : (
                  <p className="mt-3 border-t border-border pt-3 text-sm text-muted-foreground">
                    {c.status === "published"
                      ? `Sin gasto todavía. Rendimiento: ${NONE.toLowerCase()}.`
                      : "Todavía no se publicó."}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {(count ?? 0) > rows.length && (
        <p className="text-sm text-muted-foreground">
          Se muestran las {rows.length} más nuevas de {count}. Usá los filtros
          para encontrar las demás.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Números del último año. Dos piezas solo se pueden comparar si corrieron
        en el mismo conjunto: eso se ve en Pauta, adentro de cada campaña.
      </p>
    </div>
  );
}
