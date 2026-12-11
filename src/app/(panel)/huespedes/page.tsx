import type { Metadata } from "next";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Pagination, pageFrom } from "@/components/panel/pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getPanelContext } from "@/lib/auth";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Huéspedes" };

const PAGE_SIZE = 25;

export default async function HuespedesPage({
  searchParams,
}: PageProps<"/huespedes">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
  const q = textParam(sp.q);
  const page = pageFrom(sp.pagina);

  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<Users />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }

  const supabase = await createClient();
  let query = supabase
    .from("guests")
    .select(
      "id, display_name, email, phone_e164, city, stays_count, lifetime_value_cents, first_seen_at, last_seen_at",
      {
        count: "exact",
      },
    )
    .eq("org_id", ctx.current.orgId)
    .is("merged_into", null);
  // Solo letras, números y signos comunes: así el texto no rompe el filtro.
  const term = q.replace(/[^\p{L}\p{N}@.+\s-]/gu, "").slice(0, 60);
  if (term) {
    query = query.or(
      `display_name.ilike.%${term}%,email.ilike.%${term}%,phone_e164.ilike.%${term}%`,
    );
  }
  const { data: guests, count } = await query
    .order("lifetime_value_cents", { ascending: false })
    .order("last_seen_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Huéspedes"
        description={`${(count ?? 0).toLocaleString("es-AR")} ${term ? "encontrados" : "en total"}. Ordenados por valor de vida: reservas confirmadas y estadías.`}
      />

      <form className="mt-6 flex max-w-md gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          Buscar huésped
        </label>
        <Input
          id="q"
          name="q"
          defaultValue={q}
          placeholder="Nombre, email o teléfono"
        />
        <Button type="submit" variant="outline">
          Buscar
        </Button>
      </form>

      {!guests || guests.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<Users />}
          title={
            term ? "No hay huéspedes con ese dato" : "Todavía no hay huéspedes"
          }
          description={
            term
              ? "Probá con otra parte del nombre o del teléfono."
              : "Aparecen solos cuando alguien escribe o reserva."
          }
        />
      ) : (
        <>
          <div className="mt-6 overflow-hidden rounded-xl border border-border bg-card">
            <table className="w-full text-sm" data-testid="guest-list">
              <thead className="hidden border-b border-border bg-muted/50 text-left text-xs text-muted-foreground md:table-header-group">
                <tr>
                  <th className="px-4 py-2 font-medium">Huésped</th>
                  <th className="px-4 py-2 font-medium">Ciudad</th>
                  <th className="px-4 py-2 text-right font-medium">Estadías</th>
                  <th className="px-4 py-2 text-right font-medium">
                    <span className="inline-flex items-center gap-2">
                      Valor de vida <ConfidenceBadge level="verified" />
                    </span>
                  </th>
                  <th className="px-4 py-2 font-medium">Primer contacto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {guests.map((g) => (
                  <tr
                    key={g.id}
                    className="flex flex-wrap items-baseline gap-x-3 px-4 py-3 md:table-row md:p-0"
                  >
                    <td className="w-full md:w-auto md:px-4 md:py-3">
                      <p className="font-medium">
                        {g.display_name ?? "Sin nombre"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {[g.email, g.phone_e164].filter(Boolean).join(" · ")}
                      </p>
                    </td>
                    <td className="text-muted-foreground md:px-4 md:py-3">
                      {g.city ?? "Sin dato"}
                    </td>
                    <td className="md:px-4 md:py-3 md:text-right">
                      <span className="md:hidden">Estadías: </span>
                      {g.stays_count}
                    </td>
                    <td className="font-medium tabular-nums md:px-4 md:py-3 md:text-right">
                      {g.lifetime_value_cents > 0
                        ? formatMoney(
                            g.lifetime_value_cents,
                            ctx.current!.currency,
                          )
                        : "Sin reservas"}
                    </td>
                    <td className="text-xs text-muted-foreground md:px-4 md:py-3 md:text-sm">
                      {formatDate(g.first_seen_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={count ?? 0}
            basePath="/huespedes"
            params={{ q: term || undefined }}
          />
        </>
      )}
    </div>
  );
}
