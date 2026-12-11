import type { Metadata } from "next";
import { ButtonLink } from "@/components/button-link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/empty-state";
import { getPanelContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Consola Full House" };

export default async function ConsolaPage() {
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

  return (
    <div className="dark -mx-4 -my-6 min-h-full bg-background px-4 py-6 text-foreground lg:-mx-8 lg:-my-8 lg:px-8 lg:py-8">
      <div className="mx-auto max-w-5xl">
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
