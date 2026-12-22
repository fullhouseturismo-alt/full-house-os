// Tipos de huésped: quiénes son, qué valoran, qué compran y por dónde llegan. Los números salen de las
// reservas; el nombre y la descripción los escribe la IA con esos datos (PROXY).
import type { Metadata } from "next";
import { z } from "zod";
import { ActionForm } from "@/components/desk/action-form";
import { Tabs } from "@/components/desk/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import {
  cash,
  DemoNote,
  NoFinance,
  PickProperty,
  REPORT_TABS,
} from "@/components/revenue/parts";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { canSeeFinance } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import { generatePersonasAction } from "../actions";

export const metadata: Metadata = { title: "Tipos de huésped" };
export const maxDuration = 300;

const Traits = z.record(z.string(), z.string()).catch({});
const Brief = z
  .object({ values: z.string(), buys: z.string(), approach: z.string() })
  .partial()
  .catch({});

export default async function PersonasPage() {
  const ctx = await getPanelContext();
  const p = ctx.current;
  if (!p) return <PickProperty title="Tipos de huésped" />;
  if (!(await canSeeFinance(ctx, p)))
    return <NoFinance title="Tipos de huésped" />;
  const { data } = await (
    await createClient()
  )
    .from("personas")
    .select(
      "id, name, description, size, avg_value_cents, traits, best_offers, brief, generated_at",
    )
    .eq("property_id", p.id)
    .not("cluster_key", "is", null)
    .order("size", { ascending: false })
    .limit(20);
  const list = data ?? [];
  const currency = p.currency === "USD" ? "USD" : "ARS";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Tipos de huésped"
        description="Quiénes vienen, qué valoran y qué ofrecerles. Se rehace el primer día de cada mes."
      />
      <Tabs items={REPORT_TABS} current="/informes/huespedes" />
      {p.isDemo && <DemoNote />}
      <ActionForm
        action={generatePersonasAction}
        submit={list.length ? "Actualizar ahora" : "Armar ahora"}
        hidden={{ propertyId: p.id }}
        variant="outline"
        testId="personas-generar"
      />
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="sin-personas">
          Todavía no hay fichas. Hacen falta al menos 8 huéspedes del mismo tipo
          que ya hayan reservado.
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {list.map((x) => {
            const t = Traits.parse(x.traits);
            const b = Brief.parse(x.brief);
            const offers = z.array(z.string()).catch([]).parse(x.best_offers);
            return (
              <li
                key={x.id}
                className="rounded-xl border border-border bg-card p-4 sm:p-5"
                data-testid="persona"
              >
                <p className="text-xs text-muted-foreground">{t.grupo}</p>
                <h2 className="mt-1 font-heading text-xl font-semibold">
                  {x.name}
                </h2>
                <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">Huéspedes</dt>
                    <dd className="font-semibold tabular-nums">{x.size}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Gastó cada uno
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      {cash(x.avg_value_cents, currency)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Extras por estadía
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      {cash(Number(t.extras_cents ?? 0), currency)}
                    </dd>
                  </div>
                </dl>
                <p className="mt-4 text-sm">{x.description}</p>
                <dl className="mt-4 space-y-3 text-sm">
                  {[
                    ["Qué valoran", b.values],
                    ["Qué compran", b.buys],
                    ["Cómo llegarles", b.approach],
                    ["Qué ofrecerles", offers.join(", ")],
                    ["Reservan por", t.llegan_por],
                    ["De dónde vienen", t.origen],
                  ]
                    .filter(([, v]) => v)
                    .map(([label, v]) => (
                      <div key={label}>
                        <dt className="text-xs font-medium text-muted-foreground">
                          {label}
                        </dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                </dl>
                <p className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                  <ConfidenceBadge level="proxy" /> Números de las reservas,
                  texto de la IA. {formatDate(x.generated_at)}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
