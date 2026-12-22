import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { pct } from "@/components/ads/parts";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { MonthNav, cash } from "@/components/revenue/parts";
import { textParam } from "@/components/panel/page-header";
import { lowest } from "@/domain/metrics/ads";
import { kpisOf, monthOf, waitText } from "@/domain/revenue/panel";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { loadPanel } from "../revenue/data";

export const metadata: Metadata = { title: "Consola Full House" };

/** Más alojamientos que estos no se leen de una vez: la pantalla tardaría demasiado. */
const MAX_COMPARED = 24;

export default async function ConsolaPage({
  searchParams,
}: PageProps<"/consola">) {
  const ctx = await getPanelContext();
  if (!ctx.isAgency) redirect("/");

  const supabase = await createClient();
  const { data: clients } = await supabase
    .from("agency_clients")
    .select(
      "client_org_id, access_level, organizations!agency_clients_client_org_id_fkey(name, is_demo, properties(id))",
    )
    .order("created_at", { ascending: false });

  const totalProperties = ctx.properties.length;

  // Comparación: solo los clientes que le dieron a Full House acceso completo.
  const month = monthOf(
    textParam((await searchParams).mes),
    toLocalDateString(new Date()),
  );
  const orgs = [...new Set(ctx.properties.map((p) => p.orgId))];
  const allowed = new Set(
    (
      await Promise.all(
        orgs.map(async (id) => {
          const { data } = await supabase.rpc("can_read", {
            target: id,
            area: "management",
          });
          return data === true ? [id] : [];
        }),
      )
    ).flat(),
  );
  const visible = ctx.properties.filter(
    (p) => allowed.has(p.orgId) && canManage(ctx, p.orgId, p.id),
  );
  const rows = await Promise.all(
    visible.slice(0, MAX_COMPARED).map(async (p) => {
      const d = await loadPanel(supabase, p.id, month.from, month.to);
      return { p, d, k: kpisOf(d) };
    }),
  );
  rows.sort((a, b) => (b.k.occupancy ?? -1) - (a.k.occupancy ?? -1));

  return (
    <div className="dark -mx-4 -my-6 min-h-full bg-background px-4 py-6 text-foreground lg:-mx-8 lg:-my-8 lg:px-8 lg:py-8">
      <div className="mx-auto max-w-6xl">
        <p className="text-sm tracking-wider text-brand uppercase">
          Consola Full House
        </p>
        <h1 className="mt-1 text-3xl font-semibold">Cartera de clientes</h1>

        <dl className="mt-8 grid grid-cols-2 gap-4 sm:max-w-md">
          <div className="rounded-xl border border-border p-4">
            <dt className="text-sm text-muted-foreground">Clientes</dt>
            <dd className="mt-1 font-heading text-3xl">
              {clients?.length ?? 0}
            </dd>
          </div>
          <div className="rounded-xl border border-border p-4">
            <dt className="text-sm text-muted-foreground">Alojamientos</dt>
            <dd className="mt-1 font-heading text-3xl">{totalProperties}</dd>
          </div>
        </dl>

        {rows.length > 0 && (
          <section className="mt-8" data-testid="comparacion">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-heading text-xl font-semibold">
                Alojamientos comparados
              </h2>
              <MonthNav path="/consola" month={month.key} />
            </div>
            <ul className="mt-4 space-y-3">
              {rows.map(({ p, d, k }) => {
                const facts: [string, string][] = [
                  ["Ocupación", pct(k.occupancy)],
                  ["ADR", cash(k.adrCents, d.currency)],
                  ["RevPAR", cash(k.revparCents, d.currency)],
                  ["Facturación", cash(k.revenueCents, d.currency)],
                  ["Directas", pct(k.directShare)],
                  ["Cotización a seña", pct(k.depositRate)],
                  ["Primera respuesta", waitText(d.response.median)],
                  ["Señas del asistente", String(d.assistant.count)],
                ];
                return (
                  <li
                    key={p.id}
                    className="rounded-xl border border-border p-4"
                    data-testid="fila"
                  >
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      {p.name}
                      {p.isDemo && (
                        <span className="text-xs font-normal text-muted-foreground">
                          Demostración
                        </span>
                      )}
                      <ConfidenceBadge
                        level={lowest([d.assistant.confidence])}
                        className="ml-auto"
                      />
                    </p>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 lg:grid-cols-8">
                      {facts.map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <dt className="text-xs text-muted-foreground">
                            {label}
                          </dt>
                          <dd className="mt-0.5 font-medium tabular-nums">
                            {value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
            {visible.length > rows.length && (
              <p className="mt-3 text-sm text-muted-foreground">
                Se comparan los primeros {rows.length} de {visible.length}.
              </p>
            )}
          </section>
        )}

        {!clients || clients.length === 0 ? (
          <EmptyState
            className="mt-8"
            title="Todavía no hay clientes"
            description="Dá de alta el primer alojamiento y queda como cliente de Full House."
            action={
              ctx.isAgencyAdmin && (
                <ButtonLink href="/alojamientos/nuevo">
                  Nuevo alojamiento
                </ButtonLink>
              )
            }
          />
        ) : (
          <ul className="mt-8 divide-y divide-border overflow-hidden rounded-xl border border-border">
            {clients.map((c) => (
              <li
                key={c.client_org_id}
                className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3"
              >
                <p className="min-w-0 flex-1 truncate font-medium">
                  {c.organizations?.name}
                </p>
                <p className="text-sm text-muted-foreground">
                  {c.organizations?.properties.length ?? 0} alojamiento(s)
                </p>
                <p className="text-xs text-muted-foreground">
                  {c.access_level === "full"
                    ? "Acceso completo"
                    : "Solo comercial"}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
