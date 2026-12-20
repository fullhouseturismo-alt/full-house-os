// Catálogo de ofertas: qué se vende, a quién, en qué momento y cómo le va a cada una.
import type { Metadata } from "next";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Fold, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  CATALOG_TEMPLATES,
  CATEGORIES,
  CATEGORY_LABEL,
} from "@/domain/offers/catalog";
import {
  SEGMENT_LABEL,
  SEGMENTS,
  WINDOW_LABEL,
  WINDOWS,
  type Segment,
} from "@/domain/offers/moments";
import { getPanelContext } from "@/lib/auth";
import { centsToInput, formatMoney } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { photoUrl } from "@/lib/photos";
import { createClient, createServiceReader } from "@/lib/supabase/server";
import { CONCIERGE_TABS } from "../tabs";
import { addTemplatesAction, saveOfferAction } from "./actions";
import { OfferPhoto } from "./photo";

export const metadata: Metadata = { title: "Ofertas" };

const SELECT =
  "h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm";

export default async function OfertasPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p)
    return <EmptyState title="Ofertas" description="Elegí un alojamiento." />;
  const db = await createClient();
  const editable = canManage(ctx, p.orgId, p.id);
  const { data } = await db
    .from("offers")
    .select(
      "id, name, description, category, price_cents, cost_cents, currency, image_path, segments, windows, daily_capacity, active",
    )
    .eq("property_id", p.id)
    .order("active", { ascending: false })
    .order("name");
  const offers = data ?? [];
  // Cómo le va a cada una: solo si la persona pudo leer las ofertas de este alojamiento.
  const learning = offers.length
    ? (
        await (
          await createServiceReader()
        ).rpc("offer_learning", { p_property_id: p.id })
      ).data
    : null;
  const stats = new Map<string, { shown: number; accepted: number }>();
  for (const l of learning ?? []) {
    const s = stats.get(l.offer_id) ?? { shown: 0, accepted: 0 };
    stats.set(l.offer_id, {
      shown: s.shown + Number(l.shown),
      accepted: s.accepted + Number(l.accepted),
    });
  }
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Ofertas"
        description="Lo que tus huéspedes pueden sumar antes de llegar y durante la estadía. El sistema destaca una por vez y aprende cuál le conviene a cada tipo de huésped."
      />
      <Tabs items={CONCIERGE_TABS} current="/conserje/ofertas" />
      {editable && (
        <div className="mt-5 space-y-3">
          <Fold title="Crear una oferta" testId="offer-new">
            <OfferForm propertyId={p.id} />
          </Fold>
          <Fold title="Arrancar con una plantilla" testId="offer-templates">
            <p className="mb-3 text-sm text-muted-foreground">
              Suma ideas según tu tipo de alojamiento. Quedan apagadas y sin
              precio hasta que las completes.
            </p>
            <div className="flex flex-wrap gap-3">
              {Object.entries(CATALOG_TEMPLATES).map(([key, t]) => (
                <ActionForm
                  key={key}
                  action={addTemplatesAction}
                  submit={t.label}
                  variant="outline"
                  hidden={{ propertyId: p.id, template: key }}
                  testId={`template-${key}`}
                />
              ))}
            </div>
          </Fold>
        </div>
      )}
      {offers.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">
          Todavía no hay ofertas.
        </p>
      ) : (
        <ul className="mt-5 space-y-4">
          {offers.map((o) => {
            const s = stats.get(o.id);
            const currency = o.currency === "USD" ? "USD" : "ARS";
            return (
              <li key={o.id} data-testid="offer-row" data-offer={o.name}>
                <Section
                  title={o.name}
                  aside={
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs ${o.active ? "border-success/50 bg-success/15" : "border-border text-muted-foreground"}`}
                    >
                      {o.active ? "Activa" : "Apagada"}
                    </span>
                  }
                >
                  <p className="text-sm">
                    {o.price_cents > 0 ? (
                      <>
                        <span className="font-medium">
                          {formatMoney(o.price_cents, currency)}
                        </span>
                        <span className="text-muted-foreground">
                          {" "}
                          ·{" "}
                          {o.cost_cents > 0
                            ? `te quedan ${formatMoney(o.price_cents - o.cost_cents, currency)} por venta`
                            : "sin costo cargado"}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        Falta el precio
                      </span>
                    )}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {CATEGORY_LABEL[o.category]} ·{" "}
                    {o.segments.length
                      ? o.segments
                          .map((x) => SEGMENT_LABEL[x as Segment] ?? x)
                          .join(", ")
                      : "Para todos"}
                    {o.daily_capacity
                      ? ` · hasta ${o.daily_capacity} por día`
                      : ""}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {o.windows.map((w) => WINDOW_LABEL[w]).join(", ")}
                  </p>
                  {o.category === "upgrade" && (
                    <p className="mt-1 text-sm text-muted-foreground">
                      La ofrece recepción: depende del lugar que haya, así que
                      no aparece en el celular del huésped.
                    </p>
                  )}
                  {s && (
                    <p
                      className="mt-2 flex flex-wrap items-center gap-2 text-sm"
                      data-testid="offer-stats"
                    >
                      Mostrada {s.shown} {s.shown === 1 ? "vez" : "veces"},
                      aceptada {s.accepted} (
                      {Math.round((s.accepted / s.shown) * 100)}%)
                      <ConfidenceBadge level="verified" />
                    </p>
                  )}
                  {editable && (
                    <div className="mt-3">
                      <Fold title="Editar" testId="offer-edit">
                        <OfferPhoto
                          propertyId={p.id}
                          offerId={o.id}
                          name={o.name}
                          url={o.image_path ? photoUrl(o.image_path) : null}
                        />
                        <div className="mt-4">
                          <OfferForm propertyId={p.id} offer={o} />
                        </div>
                      </Fold>
                    </div>
                  )}
                </Section>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

type Offer = {
  id: string;
  name: string;
  description: string | null;
  category: (typeof CATEGORIES)[number];
  price_cents: number;
  cost_cents: number;
  segments: string[];
  windows: string[];
  daily_capacity: number | null;
  active: boolean;
};

function OfferForm({
  propertyId,
  offer: o,
}: {
  propertyId: string;
  offer?: Offer;
}) {
  const id = o?.id ?? "nueva";
  return (
    <ActionForm
      action={saveOfferAction}
      submit={o ? "Guardar" : "Crear"}
      keep={!!o}
      hidden={{ propertyId, ...(o ? { offerId: o.id } : {}) }}
      testId="offer-form"
      className="space-y-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" htmlFor={`name-${id}`}>
          <Input
            id={`name-${id}`}
            name="name"
            required
            maxLength={80}
            defaultValue={o?.name}
          />
        </Field>
        <Field label="Categoría" htmlFor={`cat-${id}`}>
          <select
            id={`cat-${id}`}
            name="category"
            defaultValue={o?.category ?? "food"}
            className={SELECT}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Field>
        <div className="sm:col-span-2">
          <Field
            label="Descripción"
            htmlFor={`desc-${id}`}
            hint="Qué incluye, en una o dos frases."
          >
            <textarea
              id={`desc-${id}`}
              name="description"
              rows={2}
              maxLength={300}
              defaultValue={o?.description ?? ""}
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm"
            />
          </Field>
        </div>
        <Field label="Precio" htmlFor={`price-${id}`}>
          <Input
            id={`price-${id}`}
            name="price"
            inputMode="decimal"
            placeholder="14.000"
            defaultValue={
              o && o.price_cents > 0 ? centsToInput(o.price_cents) : ""
            }
          />
        </Field>
        <Field
          label="Costo"
          htmlFor={`cost-${id}`}
          hint="Lo que te sale a vos. El huésped no lo ve."
        >
          <Input
            id={`cost-${id}`}
            name="cost"
            inputMode="decimal"
            placeholder="6.000"
            defaultValue={
              o && o.price_cents > 0 ? centsToInput(o.cost_cents) : ""
            }
          />
        </Field>
        <Field
          label="Cupo por día"
          htmlFor={`cap-${id}`}
          hint="Vacío: sin límite."
        >
          <Input
            id={`cap-${id}`}
            name="daily_capacity"
            type="number"
            min={1}
            max={500}
            defaultValue={o?.daily_capacity ?? ""}
          />
        </Field>
      </div>
      <Checks
        legend="Para quién (sin marcar: para todos)"
        name="segments"
        items={SEGMENTS.map((s) => [s, SEGMENT_LABEL[s]])}
        on={o?.segments ?? []}
      />
      <Checks
        legend="Cuándo ofrecerla"
        name="windows"
        items={WINDOWS.map((w) => [w, WINDOW_LABEL[w]])}
        on={o?.windows ?? []}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="active"
          defaultChecked={o?.active ?? true}
          className="size-4"
        />
        Activa
      </label>
    </ActionForm>
  );
}

function Checks({
  legend,
  name,
  items,
  on,
}: {
  legend: string;
  name: string;
  items: [string, string][];
  on: string[];
}) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">{legend}</legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {items.map(([value, label]) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={name}
              value={value}
              defaultChecked={on.includes(value)}
              className="size-4"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
