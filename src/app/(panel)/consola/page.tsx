import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { MonthNav } from "@/components/revenue/parts";
import { textParam } from "@/components/panel/page-header";
import { byUrgency, comparePeers } from "@/domain/console/portfolio";
import { monthOf } from "@/domain/revenue/panel";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { PropertyCard } from "./card";
import { loadCards } from "./data";
import { FailedCard } from "./failed-card";
import { OpenProperty } from "./open-property";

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
  const { cards, failed } = await loadCards(
    supabase,
    visible.slice(0, MAX_COMPARED),
    month,
  );
  const rows = byUrgency(cards);
  const all = rows.map((r) => r.compare);
  const urgent = rows.filter((r) => r.high > 0).length;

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

        {rows.length + failed.length > 0 && (
          <section className="mt-8" data-testid="comparacion">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-heading text-xl font-semibold">
                Tus alojamientos
              </h2>
              <MonthNav path="/consola" month={month.key} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Primero los que más te necesitan.{" "}
              {urgent > 0
                ? `${urgent} con algo urgente.`
                : failed.length === 0 && "Ninguno tiene algo urgente."}
            </p>
            <ul className="mt-4 space-y-3">
              {failed.map((p) => (
                <FailedCard key={p.id} name={p.name} />
              ))}
              {rows.map((r) => (
                <PropertyCard
                  key={r.p.id}
                  card={r}
                  peers={comparePeers(r.compare, all)}
                  open={<OpenProperty id={r.p.id} name={r.p.name} />}
                />
              ))}
            </ul>
            {visible.length > MAX_COMPARED && (
              <p className="mt-3 text-sm text-muted-foreground">
                Se muestran los primeros {MAX_COMPARED} de {visible.length}.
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
