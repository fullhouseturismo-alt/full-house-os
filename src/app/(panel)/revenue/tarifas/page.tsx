// Sugerencias de tarifa: dónde conviene subir y por qué, para aprobar de a una. Las fechas flojas no
// bajan de precio: se muestran con la palanca que propone Contacto y viaje.
import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { Field, Fold, Section, Tabs } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import {
  cash,
  DemoNote,
  NoFinance,
  PickProperty,
  REVENUE_TABS,
} from "@/components/revenue/parts";
import { Input } from "@/components/ui/input";
import { z } from "zod";
import { LEVER_TEXT, type Lever } from "@/domain/contact/gaps";
import { adjustPrice } from "@/domain/pms/rates";
import { longWeekends } from "@/domain/revenue/holidays";
import { nightsText } from "@/domain/revenue/rate-rules";
import { HORIZON_DAYS } from "@/domain/revenue/suggestions";
import { addDays } from "@/domain/booking/stay";
import { getPanelContext } from "@/lib/auth";
import { formatDate, toLocalDateString } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import {
  decideSuggestionAction,
  refreshSuggestionsAction,
  removeEventAction,
  saveEventAction,
} from "../actions";

export const metadata: Metadata = { title: "Sugerencias de tarifa" };

const TITLE = "Sugerencias de tarifa";
const day = (d: string) => formatDate(d, "UTC");
const span = (a: string, b: string) =>
  a === b ? day(a) : `${day(a)} al ${day(b)}`;
const Reasons = z.array(z.object({ text: z.string() }));

export default async function RateSuggestionsPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title={TITLE} />;
  if (!(await canSeeFinance(ctx, p))) return <NoFinance title={TITLE} />;
  const today = toLocalDateString(new Date());
  const db = await createClient();
  const [suggestions, events, gaps] = await Promise.all([
    db
      .from("rate_suggestions")
      .select(
        "id, unit_type_id, date_from, date_to, pct, reasons, price_from_cents, price_to_cents, currency, status, decided_at, unit_types(name)",
      )
      .eq("property_id", p.id)
      .in("status", ["proposed", "approved", "dismissed"])
      .gte("date_to", today)
      .order("date_from")
      .order("id")
      .limit(300),
    db
      .from("calendar_events")
      .select("id, name, starts_on, ends_on")
      .eq("property_id", p.id)
      .gte("ends_on", today)
      .order("starts_on")
      .limit(100),
    db
      .from("gap_fill_proposals")
      .select("id, date_from, date_to, lever, occupancy")
      .eq("property_id", p.id)
      .eq("status", "proposed")
      .gte("date_to", today)
      .order("date_from")
      .limit(20),
  ]);
  const rows = suggestions.data ?? [];
  // Una fecha que ya pasó no se puede subir: el tramo se muestra recién desde mañana.
  const all = rows.filter(
    (s) => s.status === "proposed" && s.date_from > today,
  );
  const FIRST = 6;
  const past = rows.filter((s) => s.status !== "proposed");
  const own = { propertyId: p.id };

  const list = (items: typeof all) => (
    <ul className="space-y-3">
      {items.map((s) => {
        const pct = Number(s.pct);
        const currency = s.currency === "USD" ? "USD" : "ARS";
        const low = Number(s.price_from_cents);
        const high = Number(s.price_to_cents);
        const range = (a: number, b: number) =>
          a === b
            ? cash(a, currency)
            : `${cash(a, currency)} a ${cash(b, currency)}`;
        return (
          <li
            key={s.id}
            className="rounded-lg border border-border p-4"
            data-testid="sugerencia"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium">{s.unit_types?.name}</p>
                <p className="text-sm text-muted-foreground">
                  {span(s.date_from, s.date_to)} (
                  {nightsText(s.date_from, s.date_to)})
                </p>
              </div>
              <p className="text-lg font-semibold tabular-nums">
                +{String(pct).replace(".", ",")}%
              </p>
            </div>
            <p className="mt-2 text-sm tabular-nums">
              De {range(low, high)} a{" "}
              <strong>
                {range(adjustPrice(low, pct), adjustPrice(high, pct))}
              </strong>{" "}
              por noche
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {Reasons.catch([])
                .parse(s.reasons)
                .map((r) => (
                  <li key={r.text}>{r.text}</li>
                ))}
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <ActionForm
                action={decideSuggestionAction}
                submit="Subir tarifa"
                confirm="Se cambia en todos los planes y se avisa a los portales conectados. ¿Confirmás?"
                hidden={{ ...own, id: s.id, decision: "approve" }}
                size="sm"
                testId="aprobar"
              />
              <ActionForm
                action={decideSuggestionAction}
                submit="Descartar"
                hidden={{ ...own, id: s.id, decision: "dismiss" }}
                size="sm"
                variant="ghost"
                testId="descartar"
              />
            </div>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={TITLE}
        description={`Se miran las tarifas y las reservas de los próximos ${HORIZON_DAYS} días. Solo se sugiere subir, y nada cambia hasta que lo aprobás.`}
      />
      <Tabs items={REVENUE_TABS} current="/revenue/tarifas" />
      {p.isDemo && <DemoNote />}

      <Section
        title="Para aprobar"
        testId="sugerencias"
        aside={<ConfidenceBadge level="proxy" />}
      >
        <ActionForm
          action={refreshSuggestionsAction}
          submit="Calcular ahora"
          hidden={own}
          variant="outline"
          testId="calcular"
          className="mb-4 space-y-3"
        />
        {all.length === 0 ? (
          <p
            className="text-sm text-muted-foreground"
            data-testid="sin-sugerencias"
          >
            No hay fechas para subir. Se calculan todas las mañanas a las 6.
          </p>
        ) : (
          <div className="space-y-3">
            {list(all.slice(0, FIRST))}
            {all.length > FIRST && (
              <Fold
                title={`Ver ${all.length - FIRST} más`}
                testId="mas-sugerencias"
              >
                {list(all.slice(FIRST))}
              </Fold>
            )}
          </div>
        )}
      </Section>

      <Section title="Fechas flojas" testId="flojas">
        <p className="text-sm text-muted-foreground">
          Acá el precio no se toca. Se mueven con un paquete, una temática,
          escasez real, un regalo o quitando riesgo.
        </p>
        {(gaps.data ?? []).length === 0 ? (
          <p className="mt-3 text-sm">
            Hoy no hay propuestas para fechas flojas.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-border text-sm">
            {gaps.data!.map((g) => (
              <li key={g.id} className="py-2.5">
                <span className="font-medium">
                  {span(g.date_from, g.date_to)}
                </span>
                : {Math.round(Number(g.occupancy) * 100)}% ocupado. Propuesta:{" "}
                {LEVER_TEXT[g.lever as Lever].toLowerCase()}.
              </li>
            ))}
          </ul>
        )}
        <ButtonLink
          variant="outline"
          size="sm"
          href="/contacto/fechas-flojas"
          className="mt-4"
        >
          Ver las campañas propuestas
        </ButtonLink>
      </Section>

      <Section title="Eventos y feriados" testId="eventos">
        <p className="text-sm text-muted-foreground">
          Los fines de semana largos ya están contados. Sumá las fiestas y los
          eventos de tu zona, y los feriados puente que decrete el gobierno.
        </p>
        <ul className="mt-3 divide-y divide-border text-sm">
          {(events.data ?? []).map((e) => (
            <li
              key={e.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2.5"
              data-testid="evento"
            >
              <span>
                <strong className="font-medium">{e.name}</strong>,{" "}
                {span(e.starts_on, e.ends_on)}
              </span>
              <ActionForm
                action={removeEventAction}
                submit="Borrar"
                confirm="¿Borrar este evento?"
                hidden={{ ...own, id: e.id }}
                variant="ghost"
                size="sm"
              />
            </li>
          ))}
          {longWeekends(today, addDays(today, HORIZON_DAYS)).map((w) => (
            <li key={w.from} className="py-2.5 text-muted-foreground">
              {w.name}, {span(w.from, w.to)}
            </li>
          ))}
        </ul>
        <ActionForm
          action={saveEventAction}
          submit="Agregar evento"
          hidden={own}
          testId="form-evento"
          className="mt-4 space-y-3 border-t border-border pt-4"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Evento" htmlFor="name">
              <Input
                id="name"
                name="name"
                placeholder="Fiesta de la Cerveza"
                required
                maxLength={80}
              />
            </Field>
            <Field label="Primera noche" htmlFor="starts_on">
              <Input id="starts_on" name="starts_on" type="date" required />
            </Field>
            <Field label="Última noche" htmlFor="ends_on">
              <Input id="ends_on" name="ends_on" type="date" required />
            </Field>
          </div>
        </ActionForm>
      </Section>

      {past.length > 0 && (
        <Section title="Ya decididas" testId="decididas">
          <ul className="divide-y divide-border text-sm">
            {past.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap justify-between gap-2 py-2.5"
              >
                <span>
                  {s.unit_types?.name}, {span(s.date_from, s.date_to)}
                </span>
                <span className="text-muted-foreground">
                  {s.status === "approved"
                    ? `Subió ${String(Number(s.pct)).replace(".", ",")}%`
                    : "Descartada"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
