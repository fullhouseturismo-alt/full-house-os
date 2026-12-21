// Todo lo de una estadía en el mostrador: check-in, ficha, cuenta, cobros, factura y check-out.
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ButtonLink } from "@/components/button-link";
import { ActionForm } from "@/components/desk/action-form";
import { CopyLink } from "@/components/desk/copy-link";
import { surveyAnswer } from "@/domain/satisfaction/survey";
import { InvoiceSection } from "@/components/desk/invoice-section";
import { Field, Fold, Section, UnitStatusBadge } from "@/components/desk/parts";
import { RegistrationForm } from "@/components/desk/registration-form";
import { RevealDocuments } from "@/components/desk/reveal-documents";
import { FolioSection } from "@/components/desk/folio-section";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { STATUS_BADGE } from "@/components/pms/reservation-style";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { UNIT_STATUS, type UnitStatus } from "@/domain/pms/housekeeping";
import { PAYMENT_METHODS, type PaymentMethod } from "@/domain/pms/folio";
import { fiscalSettings } from "@/domain/pms/invoicing";
import { addDays } from "@/domain/booking/stay";
import { formatDate } from "@/lib/dates";
import { deskForReservation, NO_DESK } from "@/lib/desk";
import { RESERVATION_STATUS } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { appUrl } from "@/integrations/mercadopago/checkout";
import { checkInAction, checkOutAction } from "../actions";

export const metadata: Metadata = { title: "Estadía" };
const day = (d: string) => formatDate(`${d}T12:00:00Z`);

export default async function EstadiaPage({
  params,
}: PageProps<"/recepcion/[reservationId]">) {
  const { reservationId } = await params;
  const desk = await deskForReservation(reservationId);
  if (!desk) return <EmptyState title="Estadía" description={NO_DESK} />;
  const supabase = await createClient();
  const { data: r } = await supabase
    .from("reservations")
    .select(
      "id, property_id, unit_type_id, check_in, check_out, nights, adults, children, status, arrival_time, key_info, guest_token, special_requests, total_cents, paid_cents, balance_cents, room_revenue_cents, extras_revenue_cents, currency, guests(display_name, first_name, last_name, phone_e164), unit_types(name), reservation_units(unit_id, units(name, housekeeping_status))",
    )
    .eq("id", reservationId)
    .maybeSingle();
  if (!r) notFound();
  const [foliosRes, regsRes, unitsRes, invoicesRes, sessionRes, paymentsRes] =
    await Promise.all([
      supabase
        .from("folios")
        .select(
          "id, kind, label, status, balance_cents, folio_items(id, kind, description, quantity, amount_cents, posted_for, created_at, reason, source_ref)",
        )
        .eq("reservation_id", r.id)
        .order("created_at"),
      supabase
        .from("guest_registrations")
        .select(
          "id, first_name, last_name, document_type, nationality, birth_date, address, vehicle_plate, extra, is_primary, completed_via, document_photo_path, signature_path",
        )
        .eq("reservation_id", r.id)
        .order("is_primary", { ascending: false })
        .order("created_at"),
      supabase
        .from("units")
        .select("id, name, housekeeping_status")
        .eq("unit_type_id", r.unit_type_id)
        .eq("active", true)
        .order("name"),
      supabase
        .from("invoices")
        .select(
          "id, invoice_type, point_of_sale, number, total_cents, status, error, simulated, environment, related_invoice_id, customer_name",
        )
        .eq("reservation_id", r.id)
        .order("created_at"),
      supabase
        .from("cash_sessions")
        .select("id")
        .eq("property_id", r.property_id)
        .is("closed_at", null)
        .maybeSingle(),
      supabase
        .from("payments")
        .select("id, provider")
        .eq("reservation_id", r.id),
    ]);
  const { data: canSee } = await supabase.rpc("can_view_guest_docs", {
    p_org: desk.orgId,
    p_property: desk.propertyId,
  });
  const methods = new Map(
    (paymentsRes.data ?? []).map((p) => [
      `payment:${p.id}`,
      PAYMENT_METHODS[p.provider as PaymentMethod],
    ]),
  );
  const currency = r.currency === "USD" ? "USD" : "ARS";
  const unit = r.reservation_units[0];
  const balance = Number(r.balance_cents ?? 0);
  const regs = regsRes.data ?? [];
  const hidden = { reservationId: r.id };
  const confirmed = r.status === "confirmed";
  const unpaid = r.status === "tentative";
  const inHouse = r.status === "checked_in";
  const survey =
    r.status === "checked_out" ? await surveyAnswer(supabase, r.id) : null;
  // El link del huésped deja de andar una semana después de la salida.
  const surveyLink =
    r.guest_token && addDays(r.check_out, 7) >= desk.today
      ? `${appUrl().replace(/\/$/, "")}/g/${r.guest_token}/encuesta`
      : null;
  const tooEarly = r.check_in > desk.today;
  const extraGuests = Math.min(Math.max(r.adults + r.children - 1, 0), 9);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title={r.guests?.display_name ?? "Sin nombre"}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className={STATUS_BADGE[r.status]}
              data-testid="stay-status"
            >
              {RESERVATION_STATUS[r.status]}
            </Badge>
            <span>
              {unit?.units?.name ?? `${r.unit_types?.name} sin asignar`} ·{" "}
              {day(r.check_in)} al {day(r.check_out)} · {r.adults + r.children}{" "}
              {r.adults + r.children === 1 ? "persona" : "personas"}
            </span>
            {inHouse && r.key_info && <span>· {r.key_info}</span>}
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/reservas/${r.id}`} variant="outline">
              Ver reserva
            </ButtonLink>
            <ButtonLink href="/recepcion" variant="outline">
              Volver a Hoy
            </ButtonLink>
          </div>
        }
      />
      {r.special_requests && (
        <p className="mt-4 rounded-lg bg-muted/60 px-4 py-2 text-sm whitespace-pre-line">
          <strong>Pedidos:</strong> {r.special_requests}
        </p>
      )}
      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          <FolioSection
            hidden={hidden}
            currency={currency}
            totals={{
              total: Number(r.total_cents),
              paid: Number(r.paid_cents),
              balance,
              room: Number(r.room_revenue_cents),
              extras: Number(r.extras_revenue_cents),
            }}
            folios={(foliosRes.data ?? []).map((f) => ({
              ...f,
              balance_cents: Number(f.balance_cents),
              folio_items: f.folio_items
                .map((i) => ({
                  ...i,
                  method: methods.get(i.source_ref ?? "") ?? null,
                  amount_cents: Number(i.amount_cents),
                  quantity: Number(i.quantity),
                }))
                .sort((a, b) => a.created_at.localeCompare(b.created_at)),
            }))}
            canCharge={confirmed || inHouse}
            canAdjust={confirmed || inHouse || r.status === "checked_out"}
            canPay={[
              "tentative",
              "confirmed",
              "checked_in",
              "checked_out",
            ].includes(r.status)}
            cashOpen={!!sessionRes.data}
            manager={desk.manager}
          />
          {["confirmed", "checked_in", "checked_out"].includes(r.status) && (
            <InvoiceSection
              hidden={hidden}
              invoices={(invoicesRes.data ?? []).map((i) => ({
                ...i,
                total_cents: Number(i.total_cents),
                number: i.number === null ? null : Number(i.number),
              }))}
              totalCents={Number(r.total_cents)}
              currency={currency}
              issuer={fiscalSettings(desk.rawSettings)}
              guestName={
                [r.guests?.first_name, r.guests?.last_name]
                  .filter(Boolean)
                  .join(" ") ||
                (r.guests?.display_name ?? "")
              }
              manager={desk.manager}
            />
          )}
        </div>
        <div className="space-y-5">
          {unpaid && (
            <Section title="Check-in" testId="checkin-unpaid">
              <p className="text-sm">
                Todavía no hay seña. Al registrar un cobro la reserva se
                confirma sola y acá aparece el check-in. Si tenés otra garantía,
                confirmala desde{" "}
                <Link href={`/reservas/${r.id}`} className="underline">
                  la reserva
                </Link>
                .
              </p>
            </Section>
          )}
          {confirmed && (
            <Section title="Check-in" testId="checkin-card">
              {tooEarly ? (
                <p className="text-sm text-muted-foreground">
                  Llega el {day(r.check_in)}. El check-in se habilita ese día.
                </p>
              ) : (
                <ActionForm
                  action={checkInAction}
                  submit="Hacer el check-in"
                  hidden={hidden}
                  testId="checkin-form"
                >
                  <Field label="Unidad" htmlFor="unitId">
                    <NativeSelect
                      id="unitId"
                      name="unitId"
                      required
                      defaultValue={unit?.unit_id ?? ""}
                      className="w-full"
                    >
                      <NativeSelectOption value="">
                        Elegir unidad
                      </NativeSelectOption>
                      {(unitsRes.data ?? []).map((u) => (
                        <NativeSelectOption key={u.id} value={u.id}>
                          {u.name} (
                          {UNIT_STATUS[
                            u.housekeeping_status as UnitStatus
                          ].toLowerCase()}
                          )
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field label="Llave o código" htmlFor="keyInfo">
                    <Input
                      id="keyInfo"
                      name="keyInfo"
                      maxLength={120}
                      placeholder="Ej. llave 4 o código 1234"
                    />
                  </Field>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="allowDirty"
                      className="mt-1 size-4"
                    />
                    Entregar aunque figure sucia
                  </label>
                  <ul className="space-y-1 text-sm">
                    <li>
                      {regs.length
                        ? "Ficha de pasajeros completa."
                        : "Falta la ficha de pasajeros."}
                    </li>
                    <li>
                      {balance > 0
                        ? `Queda por cobrar ${formatMoney(balance, currency)}.`
                        : "Todo pagado."}
                    </li>
                  </ul>
                </ActionForm>
              )}
            </Section>
          )}
          {inHouse && (
            <Section title="Check-out" testId="checkout-card">
              <div className="space-y-4">
                {balance !== 0 ? (
                  <>
                    <p className="text-sm">
                      Para salir falta saldar{" "}
                      <strong className="tabular-nums">
                        {formatMoney(balance, currency)}
                      </strong>
                      .
                    </p>
                    {desk.manager ? (
                      <Fold title="Autorizar la salida con saldo">
                        <ActionForm
                          action={checkOutAction}
                          submit="Autorizar y hacer el check-out"
                          variant="outline"
                          hidden={hidden}
                          confirm="El huésped se va debiendo. El saldo queda en Recepción para cobrarlo después."
                          testId="checkout-debt"
                        >
                          <Field label="Motivo" htmlFor="reason">
                            <Input
                              id="reason"
                              name="reason"
                              required
                              maxLength={300}
                            />
                          </Field>
                        </ActionForm>
                      </Fold>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Si se tiene que ir con deuda, lo autoriza el dueño o
                        encargado.
                      </p>
                    )}
                  </>
                ) : (
                  <ActionForm
                    action={checkOutAction}
                    submit="Hacer el check-out"
                    hidden={hidden}
                    testId="checkout-form"
                    confirm={
                      r.check_out > desk.today
                        ? `La salida es el ${day(r.check_out)}. Se cobran todas las noches reservadas. ¿Se va antes?`
                        : "Se cierra la cuenta y la unidad pasa a limpieza."
                    }
                  />
                )}
              </div>
            </Section>
          )}
          {r.status === "checked_out" && (survey || surveyLink) && (
            <Section title="Encuesta de salida" testId="survey-card">
              {survey ? (
                <p className="text-sm">
                  Puso <strong>{survey.nps} de 10</strong>.
                </p>
              ) : (
                <div className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    Le llega sola al día siguiente de irse. Si querés, mandásela
                    vos.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <CopyLink
                      url={surveyLink!}
                      label="Copiar link de la encuesta"
                      testId="survey-link"
                    />
                    <a
                      href={surveyLink!}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center rounded-lg border border-border px-2.5 text-sm hover:bg-muted"
                    >
                      Abrir la encuesta
                    </a>
                  </div>
                </div>
              )}
            </Section>
          )}
          <Section
            title="Pasajeros"
            aside={
              unit?.units && (
                <UnitStatusBadge
                  status={unit.units.housekeeping_status as UnitStatus}
                />
              )
            }
            testId="passengers"
          >
            {regs.length > 0 ? (
              <div className="space-y-3">
                <ul className="space-y-1 text-sm">
                  {regs.map((g) => (
                    <li key={g.id}>
                      {g.first_name} {g.last_name}
                      {canSee && g.document_photo_path && (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            className="underline"
                            target="_blank"
                            rel="noreferrer"
                            href={`/recepcion/archivo/${g.id}/photo`}
                          >
                            foto
                          </a>
                        </>
                      )}
                      {canSee && g.signature_path && (
                        <>
                          {" "}
                          ·{" "}
                          <a
                            className="underline"
                            target="_blank"
                            rel="noreferrer"
                            href={`/recepcion/archivo/${g.id}/signature`}
                          >
                            firma
                          </a>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
                {canSee && (
                  <RevealDocuments
                    people={regs.map((g) => ({
                      id: g.id,
                      name: `${g.first_name} ${g.last_name}`,
                    }))}
                  />
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Todavía no completaron la ficha.
              </p>
            )}
            {(unpaid || confirmed || inHouse) && (
              <div className="mt-4 space-y-3">
                {!regs.length && r.guest_token && (
                  <CopyLink
                    url={`${appUrl().replace(/\/$/, "")}/g/${r.guest_token}/checkin`}
                    phone={r.guests?.phone_e164 ?? null}
                    property={desk.propertyName}
                  />
                )}
                <Fold
                  title={
                    regs.length
                      ? "Corregir la ficha"
                      : "Completar en el mostrador"
                  }
                  testId="desk-registration"
                >
                  <RegistrationForm
                    key={regs.map((g) => g.id).join()}
                    endpoint={`/api/recepcion/ficha/${r.id}`}
                    settings={{
                      fields: desk.settings.fields,
                      ask_photo: desk.settings.ask_photo,
                      house_rules: "",
                    }}
                    arrivalTime={r.arrival_time?.slice(0, 5) ?? ""}
                    online={false}
                    initial={
                      regs.length
                        ? regs.map((g) => {
                            const x = (g.extra ?? {}) as Record<string, string>;
                            return {
                              id: g.id,
                              first_name: g.first_name,
                              last_name: g.last_name,
                              document_type:
                                g.document_type === "passport" ||
                                g.document_type === "other"
                                  ? g.document_type
                                  : "dni",
                              // Se muestra como cargado; si falta de verdad, se ve al tocar "Ver números".
                              has_document: !!g.document_type,
                              nationality: g.nationality ?? "",
                              birth_date: g.birth_date ?? "",
                              address: g.address ?? "",
                              vehicle_plate: g.vehicle_plate ?? "",
                              occupation: x.occupation ?? "",
                              origin: x.origin ?? "",
                              destination: x.destination ?? "",
                            };
                          })
                        : [
                            {
                              first_name: r.guests?.first_name ?? "",
                              last_name: r.guests?.last_name ?? "",
                            },
                            ...Array.from({ length: extraGuests }, () => ({})),
                          ]
                    }
                  />
                </Fold>
              </div>
            )}
          </Section>
        </div>
      </div>
    </div>
  );
}
