import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Tags } from "lucide-react";
import { ButtonLink } from "@/components/button-link";
import { EmptyState } from "@/components/empty-state";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { RateEditor, type RateCell } from "@/components/pms/rate-editor";
import { addDays, isIsoDate } from "@/domain/pms/calendar";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { canManage } from "@/lib/permissions";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Tarifas" };

export default async function TarifasPage({
  searchParams,
}: PageProps<"/tarifas">) {
  const ctx = await getPanelContext();
  const sp = await searchParams;
  if (!ctx.current) {
    return (
      <EmptyState
        className="mt-8"
        icon={<Tags />}
        title="Elegí un alojamiento"
        description="Arriba, en el selector."
      />
    );
  }
  const current = ctx.current;
  const today = toLocalDateString(new Date());
  const desde = textParam(sp.desde);
  const start = isIsoDate(desde) ? desde : today;
  const daysParam = Number(textParam(sp.dias));
  const days = [14, 21, 28].includes(daysParam) ? daysParam : 14;
  const end = addDays(start, days - 1);
  const supabase = await createClient();

  const [typesRes, plansRes] = await Promise.all([
    supabase
      .from("unit_types")
      .select("id, name")
      .eq("property_id", current.id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("rate_plans")
      .select("id, name")
      .eq("property_id", current.id)
      .eq("active", true)
      .order("name"),
  ]);
  const types = typesRes.data ?? [];
  const plans = plansRes.data ?? [];
  const planParam = textParam(sp.plan);
  const plan = plans.find((p) => p.id === planParam) ?? plans[0] ?? null;

  const [ratesRes, restrRes] = await Promise.all([
    plan
      ? fetchAllPages((a, b) =>
          supabase
            .from("rates")
            .select("unit_type_id, date, price_cents")
            .eq("property_id", current.id)
            .eq("rate_plan_id", plan.id)
            .gte("date", start)
            .lte("date", end)
            .order("id")
            .range(a, b),
        )
      : Promise.resolve({
          data: [] as {
            unit_type_id: string;
            date: string;
            price_cents: number;
          }[],
        }),
    fetchAllPages((a, b) =>
      supabase
        .from("restrictions")
        .select(
          "unit_type_id, rate_plan_id, date, min_nights, closed, closed_to_arrival, closed_to_departure",
        )
        .eq("property_id", current.id)
        .is("channel", null)
        .gte("date", start)
        .lte("date", end)
        .order("id")
        .range(a, b),
    ),
  ]);

  const cells: RateCell[] = [];
  for (const t of types) {
    for (let i = 0; i < days; i++) {
      const date = addDays(start, i);
      const rate = (ratesRes.data ?? []).find(
        (r) => r.unit_type_id === t.id && r.date === date,
      );
      const rs = (restrRes.data ?? []).filter(
        (r) => r.unit_type_id === t.id && r.date === date,
      );
      // La del plan pisa a la general (sin plan).
      const restr =
        rs.find((r) => plan && r.rate_plan_id === plan.id) ??
        rs.find((r) => r.rate_plan_id === null);
      cells.push({
        typeId: t.id,
        date,
        priceCents: rate ? Number(rate.price_cents) : null,
        minNights: restr?.min_nights ?? null,
        closed: restr?.closed ?? false,
        cta: restr?.closed_to_arrival ?? false,
        ctd: restr?.closed_to_departure ?? false,
      });
    }
  }

  const qs = (over: Record<string, string | number | undefined>) => {
    const p = new URLSearchParams();
    const merged = { desde: start, dias: days, plan: plan?.id, ...over };
    for (const [k, v] of Object.entries(merged))
      if (v !== undefined && v !== "") p.set(k, String(v));
    return `/tarifas?${p.toString()}`;
  };
  const editable = canManage(ctx, current.orgId, current.id);

  return (
    <div className="mx-auto max-w-[1600px]">
      <PageHeader
        title="Tarifas"
        description="Precio por noche, estadía mínima y fechas cerradas por tipo de unidad. Lo que cargues acá lo usan el asistente, las reservas a mano y los canales."
      />

      {types.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<Tags />}
          title="Todavía no hay tipos de unidad"
          description="Primero cargá las unidades. Después volvé a poner los precios."
          action={
            <ButtonLink href="/alojamientos/unidades">
              Cargar unidades
            </ButtonLink>
          }
        />
      ) : (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <nav aria-label="Semanas" className="flex items-center gap-1">
              <ButtonLink
                href={qs({ desde: addDays(start, -7) })}
                variant="outline"
                size="icon"
                aria-label="Semana anterior"
              >
                <ChevronLeft />
              </ButtonLink>
              <ButtonLink href={qs({ desde: today })} variant="outline">
                Hoy
              </ButtonLink>
              <ButtonLink
                href={qs({ desde: addDays(start, 7) })}
                variant="outline"
                size="icon"
                aria-label="Semana siguiente"
              >
                <ChevronRight />
              </ButtonLink>
            </nav>
            <nav
              aria-label="Cantidad de días"
              className="flex items-center gap-1"
            >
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
            {plans.length > 1 && (
              <nav
                aria-label="Plan de tarifa"
                className="flex flex-wrap items-center gap-1"
              >
                {plans.map((p) => (
                  <Link
                    key={p.id}
                    href={qs({ plan: p.id })}
                    aria-current={p.id === plan?.id ? "page" : undefined}
                    className={cn(
                      "rounded-full border border-border px-3 py-1 text-sm",
                      p.id === plan?.id
                        ? "border-foreground bg-foreground text-background"
                        : "hover:bg-muted",
                    )}
                  >
                    {p.name}
                  </Link>
                ))}
              </nav>
            )}
          </div>

          {plans.length === 0 && (
            <p className="mt-4 rounded-lg border border-warning/60 bg-warning/15 px-4 py-2 text-sm">
              Este alojamiento no tiene planes de tarifa activos. Para cargar
              precios hace falta al menos uno (por ejemplo, Tarifa estándar).
              Pedíselo a Full House. Mientras tanto podés cargar estadías
              mínimas y fechas cerradas.
            </p>
          )}

          <RateEditor
            propertyId={current.id}
            currency={current.currency}
            start={start}
            days={days}
            today={today}
            types={types}
            plans={plans}
            planId={plan?.id ?? null}
            cells={cells}
            editable={editable}
          />
        </>
      )}
    </div>
  );
}
