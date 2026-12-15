// "Hoy" en recepción: quién llega, quién se va, quién está, qué se debe y qué unidades están listas.
import type { Metadata } from "next";
import Link from "next/link";
import { AutoRefresh } from "@/components/desk/auto-refresh";
import {
  DESK_TABS,
  Section,
  Tabs,
  UnitStatusBadge,
} from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { addDays } from "@/domain/booking/stay";
import { isReady, type UnitStatus } from "@/domain/pms/housekeeping";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatLongDate, formatDateTime } from "@/lib/dates";
import { getDesk, NO_DESK } from "@/lib/desk";
import { formatMoney } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Recepción" };

const SELECT =
  "id, status, check_in, check_out, adults, children, arrival_time, checked_in_at, checked_out_at, balance_cents, currency, guests(display_name), unit_types(name), reservation_units(units(id, name, housekeeping_status)), guest_registrations(id)" as const;

export default async function RecepcionPage() {
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk)
    return (
      <EmptyState
        title="Recepción"
        description={ctx.current ? NO_DESK : "Primero creá un alojamiento."}
      />
    );
  const { today, propertyId } = desk;
  const supabase = await createClient();
  const [inHouseRes, arrivalsRes, outRes, unitsRes, readyRes] =
    await Promise.all([
      supabase
        .from("reservations")
        .select(SELECT)
        .eq("property_id", propertyId)
        .eq("status", "checked_in")
        .order("check_out"),
      supabase
        .from("reservations")
        .select(SELECT)
        .eq("property_id", propertyId)
        .in("status", ["tentative", "confirmed"])
        .lte("check_in", today)
        .gt("check_out", today)
        .order("arrival_time", { nullsFirst: false }),
      fetchAllPages((a, b) =>
        supabase
          .from("reservations")
          .select(SELECT)
          .eq("property_id", propertyId)
          .eq("status", "checked_out")
          .gte("check_out", addDays(today, -60))
          .or(`balance_cents.gt.0,check_out.eq.${today}`)
          .order("id")
          .range(a, b),
      ),
      supabase
        .from("units")
        .select("id, name, housekeeping_status")
        .eq("property_id", propertyId)
        .eq("active", true)
        .order("name"),
      supabase
        .from("housekeeping_logs")
        .select("unit_id, at, units(name)")
        .eq("property_id", propertyId)
        .in("to_status", ["clean", "inspected"])
        .gte("at", new Date(new Date().getTime() - 2 * 3_600_000).toISOString())
        .order("at", { ascending: false })
        .limit(5),
    ]);
  const inHouse = inHouseRes.data ?? [];
  const arrivals = arrivalsRes.data ?? [];
  const departures = inHouse.filter((r) => r.check_out <= today);
  const staying = inHouse.filter((r) => r.check_out > today);
  const owing = outRes.data.filter((r) => Number(r.balance_cents) > 0);
  const units = unitsRes.data ?? [];
  const ready = units.filter((u) =>
    isReady(u.housekeeping_status as UnitStatus),
  );
  type Row = (typeof arrivals)[number];

  const list = (
    rows: Row[],
    empty: string,
    kind: "in" | "out" | "stay" | "debt",
  ) =>
    rows.length === 0 ? (
      <p className="text-sm text-muted-foreground">{empty}</p>
    ) : (
      <ul className="divide-y divide-border">
        {rows.map((r) => {
          const unit = r.reservation_units[0]?.units;
          const balance = Number(r.balance_cents ?? 0);
          const late =
            (kind === "in" && r.check_in < today) ||
            (kind === "out" && r.check_out < today);
          return (
            <li key={r.id}>
              <Link
                href={`/recepcion/${r.id}`}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 hover:bg-muted/40"
                data-testid={`desk-${kind}`}
              >
                <span className="min-w-0">
                  <span className="font-medium">
                    {r.guests?.display_name ?? "Sin nombre"}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {unit?.name ??
                      `${r.unit_types?.name ?? "Unidad"} sin asignar`}{" "}
                    · {r.adults + r.children}{" "}
                    {r.adults + r.children === 1 ? "persona" : "personas"}
                    {kind === "in" &&
                      r.arrival_time &&
                      ` · llega ${r.arrival_time.slice(0, 5)}`}
                    {kind === "stay" &&
                      ` · hasta el ${formatDate(`${r.check_out}T12:00:00Z`)}`}
                    {late && (
                      <strong className="text-destructive">
                        {" "}
                        · {kind === "in" ? "llegaba" : "salía"} el{" "}
                        {formatDate(
                          `${kind === "in" ? r.check_in : r.check_out}T12:00:00Z`,
                        )}
                      </strong>
                    )}
                  </span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  {r.status === "tentative" && (
                    <span className="rounded-full border border-warning/60 bg-warning/15 px-2 py-0.5 text-xs">
                      Sin seña
                    </span>
                  )}
                  {kind === "in" && r.guest_registrations.length > 0 && (
                    <span className="rounded-full border border-success/50 bg-success/15 px-2 py-0.5 text-xs">
                      Ficha lista
                    </span>
                  )}
                  {kind === "in" && unit && (
                    <UnitStatusBadge
                      status={unit.housekeeping_status as UnitStatus}
                    />
                  )}
                  <span
                    className={
                      balance > 0
                        ? "font-medium tabular-nums"
                        : "text-muted-foreground"
                    }
                  >
                    {balance > 0
                      ? `Debe ${formatMoney(balance, r.currency === "USD" ? "USD" : "ARS")}`
                      : "Pagado"}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <AutoRefresh />
      <PageHeader
        title="Recepción"
        description={
          <span className="block first-letter:uppercase">
            {formatLongDate(`${today}T12:00:00Z`)}
          </span>
        }
      />
      <Tabs items={DESK_TABS} current="/recepcion" />
      <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Llegadas", arrivals.length],
          ["Salidas", departures.length],
          ["Alojados", inHouse.length],
          ["Unidades listas", `${ready.length} de ${units.length}`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-border bg-card p-4">
            <dt className="text-xs text-muted-foreground">{k}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {(readyRes.data ?? []).length > 0 && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-success/50 bg-success/10 px-4 py-2 text-sm"
          data-testid="recently-ready"
        >
          Recién listas:{" "}
          {(readyRes.data ?? [])
            .map(
              (l) =>
                `${l.units?.name} (${formatDateTime(l.at, desk.timezone).slice(-5)})`,
            )
            .join(", ")}
        </p>
      )}
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <Section title="Llegadas" testId="arrivals">
          {list(arrivals, "No queda nadie por llegar hoy.", "in")}
        </Section>
        <Section title="Salidas" testId="departures">
          {list(departures, "No queda nadie por salir hoy.", "out")}
        </Section>
        <Section title="Alojados" testId="in-house">
          {list(staying, "Nadie más alojado.", "stay")}
        </Section>
        <div className="space-y-5">
          {owing.length > 0 && (
            <Section title="Se fueron con saldo" testId="owing">
              {list(owing, "", "debt")}
            </Section>
          )}
          <Section title="Unidades">
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-2">
              {units.map((u) => (
                <li
                  key={u.id}
                  className="flex items-center justify-between gap-2"
                >
                  <span className="truncate">{u.name}</span>
                  <UnitStatusBadge
                    status={u.housekeeping_status as UnitStatus}
                  />
                </li>
              ))}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
