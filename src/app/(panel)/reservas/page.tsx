import type { Metadata } from "next";
import Link from "next/link";
import { BedDouble } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { STATUS_BADGE } from "@/components/pms/reservation-style";
import { ReservationFilters } from "@/components/pms/reservation-filters";
import { isIsoDate } from "@/domain/pms/calendar";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Pagination, pageFrom } from "@/components/panel/pagination";
import { Badge } from "@/components/ui/badge";
import { getPanelContext } from "@/lib/auth";
import { formatDate, toLocalDateString } from "@/lib/dates";
import {
  BOOKING_CHANNEL,
  isDirectChannel,
  RESERVATION_STATUS,
} from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Reservas" };

const PAGE_SIZE = 25;

const DIRECT = [
  "direct_whatsapp",
  "direct_web",
  "direct_phone",
  "direct_instagram",
  "direct_email",
  "walk_in",
] as const;

const TABS = [
  { key: "proximas", label: "Próximas" },
  { key: "en-curso", label: "Alojados" },
  { key: "pasadas", label: "Pasadas" },
  { key: "canceladas", label: "Canceladas" },
] as const;
type Tab = (typeof TABS)[number]["key"];


export default async function ReservasPage({
  searchParams,
}: PageProps<"/reservas">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
  const tabParam = textParam(sp.ver);
  const tab: Tab = TABS.some((t) => t.key === tabParam)
    ? (tabParam as Tab)
    : "proximas";
  const page = pageFrom(sp.pagina);
  const canal = textParam(sp.canal);
  const desde = textParam(sp.desde);
  const hasta = textParam(sp.hasta);
  const filterParams = {
    canal: canal || undefined,
    desde: isIsoDate(desde) ? desde : undefined,
    hasta: isIsoDate(hasta) ? hasta : undefined,
  };
  const hrefWith = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...filterParams, ...over }))
      if (v) p.set(k, v);
    const q = p.toString();
    return q ? `/reservas?${q}` : "/reservas";
  };

  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<BedDouble />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const current = ctx.current;
  const today = toLocalDateString(new Date());
  const supabase = await createClient();

  const base = () => {
    const q = supabase
      .from("reservations")
      .select(
        "id, check_in, check_out, nights, adults, children, status, channel, total_cents, balance_cents, currency, guests(display_name), unit_types(name), reservation_units(units(name))",
        { count: "exact" },
      )
      .eq("property_id", current.id);
    let f = q;
    if (canal === "directos") f = f.in("channel", DIRECT);
    else if (canal === "ota") f = f.not("channel", "in", `(${DIRECT.join(",")})`);
    else if (canal && canal in BOOKING_CHANNEL)
      f = f.eq("channel", canal as keyof typeof BOOKING_CHANNEL);
    if (filterParams.desde) f = f.gte("check_in", filterParams.desde);
    if (filterParams.hasta) f = f.lte("check_in", filterParams.hasta);
    return f;
  };
  const filters: Record<
    Tab,
    (q: ReturnType<typeof base>) => ReturnType<typeof base>
  > = {
    proximas: (q) =>
      q
        .in("status", ["tentative", "confirmed"])
        .gte("check_in", today)
        .order("check_in"),
    "en-curso": (q) => q.eq("status", "checked_in").order("check_out"),
    pasadas: (q) =>
      q
        .in("status", ["checked_out", "no_show"])
        .order("check_out", { ascending: false }),
    canceladas: (q) =>
      q.eq("status", "cancelled").order("check_in", { ascending: false }),
  };

  const [{ data: reservations, count }, ...tabCounts] = await Promise.all([
    filters[tab](base()).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    ...TABS.map((t) => filters[t.key](base()).range(0, 0)),
  ]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Reservas"
        description="Todas las reservas del alojamiento. Tocá una para ver el detalle, moverla o cancelarla."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/reservas/importar" variant="outline" data-testid="reservations-import">
              Importar
            </ButtonLink>
            <ButtonLink href="/reservas/grupo" variant="outline" data-testid="reservations-group">
              Reserva de grupo
            </ButtonLink>
            <ButtonLink href="/reservas/nueva" data-testid="reservations-new">
              Nueva reserva
            </ButtonLink>
          </div>
        }
      />

      <ReservationFilters
        tab={tab === "proximas" ? undefined : tab}
        canal={canal}
        desde={filterParams.desde ?? ""}
        hasta={filterParams.hasta ?? ""}
      />

      <nav
        aria-label="Filtro de reservas"
        className="mt-6 flex flex-wrap gap-2"
      >
        {TABS.map((t, i) => (
          <Link
            key={t.key}
            href={hrefWith({ ver: t.key === "proximas" ? undefined : t.key })}
            aria-current={t.key === tab ? "page" : undefined}
            className={cn(
              "rounded-full border border-border px-3 py-1 text-sm",
              t.key === tab
                ? "border-foreground bg-foreground text-background"
                : "hover:bg-muted",
            )}
          >
            {t.label}{" "}
            <span className="tabular-nums opacity-70">
              {tabCounts[i]?.count ?? 0}
            </span>
          </Link>
        ))}
      </nav>

      {!reservations || reservations.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<BedDouble />}
          title="No hay reservas acá"
          description="Probá con otra pestaña o sacá los filtros. Para cargar una, tocá Nueva reserva."
        />
      ) : (
        <>
          <div className="mt-4 overflow-hidden rounded-xl border border-border bg-card">
            <table className="w-full text-sm" data-testid="reservation-list">
              <thead className="hidden border-b border-border bg-muted/50 text-left text-xs text-muted-foreground md:table-header-group">
                <tr>
                  <th className="px-4 py-2 font-medium">Huésped</th>
                  <th className="px-4 py-2 font-medium">Cabaña</th>
                  <th className="px-4 py-2 font-medium">Estadía</th>
                  <th className="px-4 py-2 font-medium">Canal</th>
                  <th className="px-4 py-2 font-medium">Estado</th>
                  <th className="px-4 py-2 text-right font-medium">
                    <span className="inline-flex items-center gap-2">
                      Total <ConfidenceBadge level="verified" />
                    </span>
                  </th>
                  <th className="px-4 py-2 text-right font-medium">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {reservations.map((r) => {
                  const unit = r.reservation_units[0]?.units?.name;
                  const currency = r.currency === "USD" ? "USD" : "ARS";
                  return (
                    <tr
                      key={r.id}
                      className="grid grid-cols-2 gap-x-3 gap-y-1 px-4 py-3 md:table-row md:p-0"
                    >
                      <td className="col-span-2 md:px-4 md:py-3">
                        <Link
                          href={`/reservas/${r.id}`}
                          className="font-medium underline-offset-2 hover:underline"
                          data-testid={`reservation-link-${r.id}`}
                        >
                          {r.guests?.display_name ?? "Sin nombre"}
                        </Link>
                        <p className="text-xs text-muted-foreground">
                          {r.adults} {r.adults === 1 ? "adulto" : "adultos"}
                          {r.children > 0 &&
                            ` y ${r.children} ${r.children === 1 ? "chico" : "chicos"}`}
                        </p>
                      </td>
                      <td className="md:px-4 md:py-3">
                        <p>{unit ?? "Sin asignar"}</p>
                        <p className="text-xs text-muted-foreground">
                          {r.unit_types?.name}
                        </p>
                      </td>
                      <td className="md:px-4 md:py-3">
                        <p className="whitespace-nowrap">
                          {formatDate(`${r.check_in}T12:00:00Z`)} al{" "}
                          {formatDate(`${r.check_out}T12:00:00Z`)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {r.nights} {r.nights === 1 ? "noche" : "noches"}
                        </p>
                      </td>
                      <td className="md:px-4 md:py-3">
                        <Badge
                          variant={
                            isDirectChannel(r.channel) ? "secondary" : "outline"
                          }
                        >
                          {BOOKING_CHANNEL[r.channel]}
                        </Badge>
                      </td>
                      <td className="md:px-4 md:py-3">
                        <Badge
                          variant="outline"
                          className={STATUS_BADGE[r.status]}
                        >
                          {RESERVATION_STATUS[r.status]}
                        </Badge>
                      </td>
                      <td className="font-medium tabular-nums md:px-4 md:py-3 md:text-right">
                        {formatMoney(r.total_cents, currency)}
                      </td>
                      <td className="tabular-nums md:px-4 md:py-3 md:text-right">
                        {r.status === "cancelled" ? (
                          <span className="text-muted-foreground">
                            No aplica
                          </span>
                        ) : (r.balance_cents ?? 0) > 0 ? (
                          <span>
                            <span className="text-muted-foreground md:hidden">
                              Saldo{" "}
                            </span>
                            {formatMoney(r.balance_cents ?? 0, currency)}
                          </span>
                        ) : (
                          <span className="text-success">Pagada</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={count ?? 0}
            basePath="/reservas"
            params={{ ver: tab === "proximas" ? undefined : tab, ...filterParams }}
          />
        </>
      )}
    </div>
  );
}
