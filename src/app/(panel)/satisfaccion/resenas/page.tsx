// Reseñas y comentarios: el pedido de reseña en Google, las reseñas importadas y lo que anota el equipo.
import type { Metadata } from "next";
import { Star } from "lucide-react";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { aspectLabel } from "@/domain/satisfaction/aspects";
import {
  MAX_RATING,
  PLATFORM_LABEL,
  type Platform,
} from "@/domain/satisfaction/reviews-import";
import { satisfactionSettings } from "@/domain/satisfaction/settings";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { canConfirmPayments, canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { SATISFACTION_TABS } from "../tabs";
import {
  importReviewsAction,
  readNowAction,
  saveNoteAction,
  saveReviewSettingsAction,
} from "./actions";

export const metadata: Metadata = { title: "Reseñas y comentarios" };
export const maxDuration = 120;

const AUDIENCE = [
  {
    value: "promoters",
    label: "Solo a quien puso 9 o 10",
    hint: "Las reglas de Google piden no elegir a quién se le pide la reseña. Si lo detecta, puede borrar reseñas de la ficha.",
  },
  {
    value: "all",
    label: "A todos los que contestan la encuesta",
    hint: "Es lo que piden las reglas de Google.",
  },
] as const;

export default async function ReviewsPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p)
    return (
      <EmptyState
        icon={<Star />}
        title="Reseñas y comentarios"
        description="Elegí un alojamiento."
      />
    );
  const db = await createClient();
  const [property, reviews, notes, units] = await Promise.all([
    db.from("properties").select("settings").eq("id", p.id).maybeSingle(),
    db
      .from("reviews")
      .select("id, platform, rating, text, author, published_at", {
        count: "exact",
      })
      .eq("property_id", p.id)
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(20),
    db
      .from("feedback_notes")
      .select("id, body, created_at, units(name)")
      .eq("property_id", p.id)
      .order("created_at", { ascending: false })
      .limit(10),
    db.from("units").select("id, name").eq("property_id", p.id).order("name"),
  ]);
  const ids = [...(reviews.data ?? []), ...(notes.data ?? [])].map((r) => r.id);
  const { data: items } = ids.length
    ? await db
        .from("feedback_items")
        .select("source_id, aspect, sentiment")
        .eq("property_id", p.id)
        .in("source_id", ids)
        .limit(400)
    : { data: [] };
  const s = satisfactionSettings(property.data?.settings);
  const manager = canManage(ctx, p.orgId, p.id);
  const desk = canConfirmPayments(ctx, p.orgId, p.id);
  const hidden = { propertyId: p.id };
  const unitList = (units.data ?? []).toSorted((a, b) =>
    a.name.localeCompare(b.name, "es", { numeric: true }),
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Reseñas y comentarios"
        description="Todo lo que dicen de tu alojamiento, ordenado por tema para el mapa."
      />
      <Tabs items={SATISFACTION_TABS} current="/satisfaccion/resenas" />
      <div className="mt-5 space-y-5">
        <Section title="Pedir reseñas en Google" testId="pedido-resena">
          {!manager && (
            <p className="mb-3 text-sm text-muted-foreground">
              Esto lo cambia el dueño o el encargado.
            </p>
          )}
          <fieldset disabled={!manager} className="min-w-0">
            <ActionForm
              keep
              action={saveReviewSettingsAction}
              submit="Guardar"
              hidden={hidden}
              testId="review-settings"
              className="space-y-4"
            >
              <Field
                label="Link para dejar la reseña"
                htmlFor="review_url"
                hint="En tu Perfil de Empresa de Google: Pedir opiniones, copiar el link. Sin link no se pide nada."
              >
                <Input
                  id="review_url"
                  name="review_url"
                  type="url"
                  maxLength={500}
                  defaultValue={s.review_url}
                  placeholder="https://g.page/r/..."
                />
              </Field>
              <fieldset className="space-y-2">
                <legend className="mb-2 text-sm font-medium">
                  A quién se la pedimos
                </legend>
                {AUDIENCE.map((a) => (
                  <label key={a.value} className="flex gap-2 text-sm">
                    <input
                      type="radio"
                      name="review_audience"
                      value={a.value}
                      defaultChecked={s.review_audience === a.value}
                      className="mt-0.5 size-4 shrink-0"
                    />
                    <span>
                      {a.label}
                      <span className="block text-xs text-muted-foreground">
                        {a.hint}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-muted-foreground">
                Aparece al terminar la encuesta de salida y, a los tres días de
                irse, en un mensaje.
              </p>
            </ActionForm>
          </fieldset>
        </Section>

        <Section title="Anotar lo que te dijeron" testId="nota">
          {desk && (
            <ActionForm
              action={saveNoteAction}
              submit="Anotar"
              hidden={hidden}
              testId="note-form"
            >
              <Field label="Qué dijo el huésped" htmlFor="note-body">
                <textarea
                  id="note-body"
                  name="body"
                  rows={3}
                  minLength={3}
                  maxLength={1500}
                  required
                  className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm"
                />
              </Field>
              <Field label="Unidad (opcional)" htmlFor="note-unit">
                <NativeSelect id="note-unit" name="unitId" defaultValue="">
                  <NativeSelectOption value="">Sin unidad</NativeSelectOption>
                  {unitList.map((u) => (
                    <NativeSelectOption key={u.id} value={u.id}>
                      {u.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
            </ActionForm>
          )}
          {(notes.data ?? []).length > 0 && (
            <ul className="mt-4 divide-y divide-border border-t border-border">
              {notes.data!.map((n) => (
                <li
                  key={n.id}
                  className="py-2.5 text-sm"
                  data-testid="note-row"
                >
                  <p className="wrap-anywhere">{n.body}</p>
                  <Meta
                    parts={[n.units?.name, formatDate(n.created_at)]}
                    items={(items ?? []).filter((i) => i.source_id === n.id)}
                  />
                </li>
              ))}
            </ul>
          )}
        </Section>

        {manager && (
          <Section title="Subir reseñas" testId="importar-resenas">
            <ActionForm
              action={importReviewsAction}
              submit="Subir"
              hidden={hidden}
              testId="reviews-import"
            >
              <Field
                label="Archivo CSV"
                htmlFor="reviews-file"
                hint="Primera fila: fecha, plataforma, puntaje, texto, autor. Sirve para Google, Booking, Tripadvisor y Airbnb. Si subís dos veces lo mismo, no se repite."
              >
                <Input
                  id="reviews-file"
                  name="file"
                  type="file"
                  accept=".csv,text/csv"
                  required
                />
              </Field>
            </ActionForm>
          </Section>
        )}

        <Section title={`Reseñas (${reviews.count ?? 0})`} testId="resenas">
          {manager && (
            <ActionForm
              action={readNowAction}
              submit="Leer lo nuevo ahora"
              variant="outline"
              size="sm"
              hidden={hidden}
              testId="read-now"
              className="mb-3 space-y-2"
            >
              <p className="text-sm text-muted-foreground">
                Encuestas, mensajes, reseñas y notas se leen solos cada un rato.
                Si no querés esperar, leelos ahora.
              </p>
            </ActionForm>
          )}
          {(reviews.data ?? []).length ? (
            <ul className="divide-y divide-border">
              {reviews.data!.map((r) => {
                const platform = r.platform as Platform;
                return (
                  <li
                    key={r.id}
                    className="py-2.5 text-sm"
                    data-testid="review-row"
                  >
                    <p className="font-medium">
                      {PLATFORM_LABEL[platform]}
                      {r.rating !== null &&
                        `: ${String(r.rating).replace(".", ",")} de ${MAX_RATING[platform]}`}
                    </p>
                    {r.text && <p className="mt-0.5 wrap-anywhere">{r.text}</p>}
                    <Meta
                      parts={[
                        r.author,
                        r.published_at && formatDate(r.published_at),
                      ]}
                      items={(items ?? []).filter((i) => i.source_id === r.id)}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">
              Todavía no hay reseñas cargadas.
            </p>
          )}
        </Section>
      </div>
    </div>
  );
}

function Meta({
  parts,
  items,
}: {
  parts: (string | null | undefined | false)[];
  items: { aspect: string; sentiment: number }[];
}) {
  return (
    <p className="mt-1 text-xs text-muted-foreground">
      {[
        ...parts,
        ...items.map(
          (i) =>
            `${aspectLabel(i.aspect)} ${i.sentiment > 0 ? "suma" : i.sentiment < 0 ? "resta" : "neutro"}`,
        ),
      ]
        .filter(Boolean)
        .join(" · ")}
    </p>
  );
}
