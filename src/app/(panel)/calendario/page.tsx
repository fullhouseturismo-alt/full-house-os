import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import {
  Rack,
  type RackBar,
  type RackBlock,
  type RackType,
} from "@/components/pms/rack";
import { BLOCK_SOURCES } from "@/domain/pms/blocks";
import { addDays, calendarWindow } from "@/domain/pms/calendar";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime, toLocalDateString } from "@/lib/dates";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Calendario" };

const VISIBLE = [
  "tentative",
  "confirmed",
  "checked_in",
  "checked_out",
] as const;

export default async function CalendarioPage({
  searchParams,
}: PageProps<"/calendario">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<CalendarDays />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const current = ctx.current;
  const today = toLocalDateString(new Date());
  const { start, days } = calendarWindow(
    textParam(sp.desde) || undefined,
    textParam(sp.dias) || undefined,
    today,
  );
  const end = addDays(start, days);
  const typeFilter = textParam(sp.tipo);
  const supabase = await createClient();

  const [typesRes, unitsRes, resRes, blocksRes] = await Promise.all([
    supabase
      .from("unit_types")
      .select("id, name")
      .eq("property_id", current.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("units")
      .select("id, name, unit_type_id")
      .eq("property_id", current.id)
      .eq("active", true)
      .order("name"),
    fetchAllPages((a, b) =>
      supabase
        .from("reservations")
        .select(
          "id, unit_type_id, check_in, check_out, status, channel, adults, children, total_cents, currency, guests(display_name), reservation_units(unit_id)",
        )
        .eq("property_id", current.id)
        .in("status", [...VISIBLE])
        .lt("check_in", end)
        .gt("check_out", start)
        .order("check_in")
        .order("id")
        .range(a, b),
    ),
    fetchAllPages((a, b) =>
      supabase
        .from("inventory_blocks")
        .select("id, unit_id, unit_type_id, starts_on, ends_on, source, reason, expires_at")
        .eq("property_id", current.id)
        .not("unit_id", "is", null)
        // Las fechas guardadas en la web que ya vencieron no ocupan lugar.
        .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
        .lt("starts_on", end)
        .gt("ends_on", start)
        .order("id")
        .range(a, b),
    ),
  ]);

  const allTypes = typesRes.data ?? [];
  const units = unitsRes.data ?? [];
  const types: RackType[] = allTypes
    .filter((t) => !typeFilter || t.id === typeFilter)
    .map((t) => ({
      id: t.id,
      name: t.name,
      units: units
        .filter((u) => u.unit_type_id === t.id)
        .map((u) => ({ id: u.id, name: u.name })),
    }));

  const bars: RackBar[] = (resRes.data ?? []).map((r) => ({
    id: r.id,
    unitId: r.reservation_units[0]?.unit_id ?? null,
    typeId: r.unit_type_id,
    checkIn: r.check_in,
    checkOut: r.check_out,
    status: r.status,
    channel: r.channel,
    guest: r.guests?.display_name ?? "Sin nombre",
    adults: r.adults,
    children: r.children,
    totalCents: r.total_cents,
    currency: r.currency === "USD" ? "USD" : "ARS",
  }));
  const blocks: RackBlock[] = (blocksRes.data ?? []).flatMap((b) =>
    b.unit_id
      ? [
          {
            id: b.id,
            unitId: b.unit_id,
            startsOn: b.starts_on,
            endsOn: b.ends_on,
            source: b.source,
            reason: b.reason,
            heldUntil: b.expires_at && formatDateTime(b.expires_at),
            removable: (BLOCK_SOURCES as readonly string[]).includes(b.source),
          },
        ]
      : [],
  );

  const qs = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { desde: start, dias: days, tipo: typeFilter, ...over };
    for (const [k, v] of Object.entries(merged))
      if (v !== undefined && v !== "") p.set(k, String(v));
    return `/calendario?${p.toString()}`;
  };

  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader
        title="Calendario"
        description="Arrastrá una reserva para cambiarla de unidad o de fecha. Tocala para ver el detalle o moverla con el formulario."
        actions={
          <ButtonLink
            href="/reservas/nueva"
            data-testid="calendar-new-reservation"
          >
            Nueva reserva
          </ButtonLink>
        }
      />

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <nav aria-label="Semanas" className="flex items-center gap-1">
          <ButtonLink
            href={qs({ desde: addDays(start, -7) })}
            variant="outline"
            size="icon"
            aria-label="Semana anterior"
            data-testid="calendar-prev"
          >
            <ChevronLeft />
          </ButtonLink>
          <ButtonLink
            href={qs({ desde: addDays(today, -2) })}
            variant="outline"
            data-testid="calendar-today"
          >
            Hoy
          </ButtonLink>
          <ButtonLink
            href={qs({ desde: addDays(start, 7) })}
            variant="outline"
            size="icon"
            aria-label="Semana siguiente"
            data-testid="calendar-next"
          >
            <ChevronRight />
          </ButtonLink>
        </nav>
        <nav aria-label="Cantidad de días" className="flex items-center gap-1">
          {[14, 21, 28].map((d) => (
            <Link
              key={d}
              href={qs({ dias: d })}
              aria-current={d === days ? "page" : undefined}
              className={cn(
                "rounded-full border border-border px-3 py-1 text-sm",
                d === days
                  ? "border-foreground bg-foreground text-background"
                  : "hover:bg-muted",
              )}
            >
              {d} días
            </Link>
          ))}
        </nav>
      </div>

      {allTypes.length > 1 && (
        <nav
          aria-label="Tipo de unidad"
          className="mt-3 flex gap-2 overflow-x-auto pb-1"
          data-testid="calendar-type-filter"
        >
          {[{ id: "", name: "Todas" }, ...allTypes].map((t) => (
            <Link
              key={t.id || "todas"}
              href={qs({ tipo: t.id || undefined })}
              aria-current={t.id === typeFilter ? "page" : undefined}
              className={cn(
                "shrink-0 rounded-full border border-border px-3 py-1 text-sm whitespace-nowrap",
                t.id === typeFilter
                  ? "border-foreground bg-foreground text-background"
                  : "hover:bg-muted",
              )}
            >
              {t.name}
            </Link>
          ))}
        </nav>
      )}

      {units.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<CalendarDays />}
          title="Todavía no hay unidades"
          description="Cargá las cabañas o habitaciones del alojamiento desde Alojamientos para ver el calendario."
          action={
            <ButtonLink href="/alojamientos">Ir a Alojamientos</ButtonLink>
          }
        />
      ) : (
        <Rack
          start={start}
          days={days}
          today={today}
          types={types}
          allTypes={allTypes.map((t) => ({
            id: t.id,
            name: t.name,
            units: units
              .filter((u) => u.unit_type_id === t.id)
              .map((u) => ({ id: u.id, name: u.name })),
          }))}
          bars={bars}
          blocks={blocks}
        />
      )}
    </div>
  );
}
