import type { Metadata } from "next";
import Link from "next/link";
import { prepaidExtras } from "@/domain/booking-engine/confirm";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { ReservationOrigin } from "@/components/ads/reservation-origin";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader } from "@/components/panel/page-header";
import { ReservationActions } from "@/components/pms/reservation-actions";
import { STATUS_BADGE, isOtaChannel } from "@/components/pms/reservation-style";
import { Badge } from "@/components/ui/badge";
import { describeAudit } from "@/domain/pms/history";
import { getPanelContext } from "@/lib/auth";
import { formatDate, formatDateTime, toLocalDateString } from "@/lib/dates";
import { BOOKING_CHANNEL, RESERVATION_STATUS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { policyText } from "../catalog";

export const metadata: Metadata = { title: "Reserva" };

const day = (d: string) => formatDate(`${d}T12:00:00Z`);

export default async function ReservaPage({
  params,
  searchParams,
}: PageProps<"/reservas/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  await getPanelContext();
  const supabase = await createClient();
  const { data: r } = await supabase
    .from("reservations")
    .select(
      "id, property_id, opportunity_id, unit_type_id, check_in, check_out, nights, adults, children, children_ages, status, channel, ota_commission_pct, total_cents, paid_cents, balance_cents, currency, external_ref, special_requests, cancel_reason, is_demo, created_at, group_id, guests(id, display_name, phone_e164, email), unit_types(name), rate_plans(name, cancellation_policy), reservation_groups(name), reservation_units(unit_id), quotes(extras)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!r) notFound();

  const [typesRes, unitsRes, auditRes, groupRes] = await Promise.all([
    supabase
      .from("unit_types")
      .select("id, name")
      .eq("property_id", r.property_id)
      .order("sort_order")
      .order("name"),
    supabase
      .from("units")
      .select("id, name, unit_type_id, active")
      .eq("property_id", r.property_id)
      .order("name"),
    supabase
      .from("audit_log")
      .select("id, action, diff, created_at")
      .eq("entity", "reservation")
      .eq("entity_id", r.id)
      .order("created_at", { ascending: false })
      .limit(50),
    r.group_id
      ? supabase
          .from("reservations")
          .select(
            "id, status, unit_types(name), reservation_units(units(name))",
          )
          .eq("group_id", r.group_id)
          .neq("id", r.id)
      : Promise.resolve({ data: [] as never[] }),
  ]);
  const units = unitsRes.data ?? [];
  const unitNames = Object.fromEntries(units.map((u) => [u.id, u.name]));
  const unitId = r.reservation_units[0]?.unit_id ?? null;
  const currency = r.currency === "USD" ? "USD" : "ARS";
  const policy = policyText(r.rate_plans?.cancellation_policy);
  const types = (typesRes.data ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    units: units
      .filter((u) => u.unit_type_id === t.id && u.active)
      .map((u) => ({ id: u.id, name: u.name })),
  }));
  const guestName = r.guests?.display_name ?? "Sin nombre";
  const prepaid = Math.min(prepaidExtras(r.quotes?.extras), r.paid_cents);
  const commission = isOtaChannel(r.channel)
    ? Math.round((r.total_cents * Number(r.ota_commission_pct)) / 100)
    : 0;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title={guestName}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={STATUS_BADGE[r.status]}
              data-testid="res-status-badge"
            >
              {RESERVATION_STATUS[r.status]}
            </Badge>
            <span>
              {day(r.check_in)} al {day(r.check_out)} · {r.nights}{" "}
              {r.nights === 1 ? "noche" : "noches"}
            </span>
            {r.is_demo && (
              <Badge variant="outline" className="border-warning/60">
                Demo
              </Badge>
            )}
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {r.status !== "cancelled" && (
              <ButtonLink href={`/recepcion/${r.id}`}>
                Cuenta y check-in
              </ButtonLink>
            )}
            <ButtonLink
              href={`/calendario?desde=${r.check_in}`}
              variant="outline"
            >
              Ver en el calendario
            </ButtonLink>
            <ButtonLink href="/reservas" variant="outline">
              Volver a reservas
            </ButtonLink>
          </div>
        }
      />

      {sp.creada === "1" && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-success/50 bg-success/10 px-4 py-2 text-sm"
          data-testid="res-created"
        >
          Reserva creada. Ya ocupa su lugar en el calendario y en los canales.
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section
            className="rounded-xl border border-border bg-card p-4 sm:p-5"
            aria-labelledby="datos"
          >
            <h2 id="datos" className="font-heading text-lg font-semibold">
              Datos
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
              <Item label="Unidad">
                <span data-testid="res-unit-name">
                  {unitId ? unitNames[unitId] : "Sin asignar"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {r.unit_types?.name}
                </span>
              </Item>
              <Item label="Personas">
                {r.adults} {r.adults === 1 ? "adulto" : "adultos"}
                {r.children > 0 &&
                  ` y ${r.children} ${r.children === 1 ? "chico" : "chicos"}`}
                {r.children_ages && r.children_ages.length > 0 && (
                  <span className="block text-xs text-muted-foreground">
                    Edades: {r.children_ages.join(", ")}
                  </span>
                )}
              </Item>
              <Item label="Canal">
                {BOOKING_CHANNEL[r.channel]}
                {r.external_ref && (
                  <span className="block text-xs text-muted-foreground">
                    Ref. {r.external_ref}
                  </span>
                )}
              </Item>
              <Item label="Plan">{r.rate_plans?.name ?? "Sin plan"}</Item>
              <Item label="Contacto">
                {r.guests ? (
                  <Link
                    href={`/huespedes/${r.guests.id}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {[r.guests.phone_e164, r.guests.email]
                      .filter(Boolean)
                      .join(" · ") || "Ver ficha"}
                  </Link>
                ) : (
                  "Sin huésped"
                )}
              </Item>
              <Item label="Cargada">{formatDateTime(r.created_at)}</Item>
            </dl>
            {r.special_requests && (
              <div className="mt-4 rounded-lg bg-muted/50 p-3 text-sm">
                <p className="text-xs text-muted-foreground">Notas y pedidos</p>
                <p className="mt-1 whitespace-pre-line">{r.special_requests}</p>
              </div>
            )}
            {r.cancel_reason && (
              <p className="mt-4 text-sm text-destructive">
                Motivo de cancelación: {r.cancel_reason}
              </p>
            )}
          </section>

          <section
            className="rounded-xl border border-border bg-card p-4 sm:p-5"
            aria-labelledby="plata"
          >
            <h2 id="plata" className="font-heading text-lg font-semibold">
              Plata
            </h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-4">
              <Money
                label="Total"
                value={formatMoney(r.total_cents, currency)}
              />
              <Money
                label="Pagado"
                value={formatMoney(r.paid_cents, currency)}
              />
              <Money
                label="Saldo"
                value={formatMoney(r.balance_cents ?? 0, currency)}
              />
              {commission > 0 && (
                <Money
                  label={`Comisión ${Number(r.ota_commission_pct)}%`}
                  value={formatMoney(commission, currency)}
                  level="proxy"
                />
              )}
            </dl>
          </section>

          {r.channel.startsWith("direct") && (
            <ReservationOrigin
              reservationId={r.id}
              opportunityId={r.opportunity_id}
            />
          )}

          {r.reservation_groups && (
            <section
              className="rounded-xl border border-border bg-card p-4 sm:p-5"
              aria-labelledby="grupo"
            >
              <h2 id="grupo" className="font-heading text-lg font-semibold">
                Grupo: {r.reservation_groups.name}
              </h2>
              <ul className="mt-3 divide-y divide-border text-sm">
                {(groupRes.data ?? []).map((g) => (
                  <li
                    key={g.id}
                    className="flex items-center justify-between py-2"
                  >
                    <Link
                      href={`/reservas/${g.id}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {g.reservation_units[0]?.units?.name ??
                        g.unit_types?.name ??
                        "Unidad"}
                    </Link>
                    <span className="text-muted-foreground">
                      {RESERVATION_STATUS[g.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section
            className="rounded-xl border border-border bg-card p-4 sm:p-5"
            aria-labelledby="historial"
          >
            <h2 id="historial" className="font-heading text-lg font-semibold">
              Historial
            </h2>
            {(auditRes.data ?? []).length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Todavía no hay cambios registrados para esta reserva.
              </p>
            ) : (
              <ol className="mt-3 space-y-3 text-sm" data-testid="res-history">
                {(auditRes.data ?? []).map((a) => (
                  <li key={a.id} className="border-l-2 border-border pl-3">
                    <p>{describeAudit(a, unitNames)}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatDateTime(a.created_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside aria-label="Acciones">
          <ReservationActions
            reservationId={r.id}
            status={r.status}
            checkIn={r.check_in}
            checkOut={r.check_out}
            unitId={unitId}
            typeId={r.unit_type_id}
            types={types}
            policy={policy}
            paid={r.paid_cents > 0 ? formatMoney(r.paid_cents, currency) : null}
            prepaidExtras={prepaid > 0 ? formatMoney(prepaid, currency) : null}
            today={toLocalDateString(new Date())}
          />
        </aside>
      </div>
    </div>
  );
}

function Item({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words">{children}</dd>
    </div>
  );
}

function Money({
  label,
  value,
  level = "verified",
}: {
  label: string;
  value: string;
  level?: "verified" | "proxy";
}) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {label} <ConfidenceBadge level={level} />
      </dt>
      <dd className="mt-0.5 font-medium tabular-nums">{value}</dd>
    </div>
  );
}
