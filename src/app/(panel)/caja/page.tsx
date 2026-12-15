// Caja del turno: abrir con un monto, ver cobros y movimientos, y cerrar contando la plata.
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { CASH_TABS, Field, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { PageHeader, textParam } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { cashRows, MOVEMENT_KIND } from "@/domain/pms/cash";
import { PAYMENT_METHODS, type PaymentMethod } from "@/domain/pms/folio";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { getDesk, NO_DESK } from "@/lib/desk";
import { formatMoney } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";
import { createClient } from "@/lib/supabase/server";
import { closeCashAction, movementAction, openCashAction } from "./actions";

export const metadata: Metadata = { title: "Caja" };
const method = (m: string) => PAYMENT_METHODS[m as PaymentMethod] ?? m;
const cur = (c: string) => (c === "USD" ? "USD" : "ARS");

export default async function CajaPage({ searchParams }: PageProps<"/caja">) {
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk)
    return (
      <EmptyState
        title="Caja"
        description={ctx.current ? NO_DESK : "Primero creá un alojamiento."}
      />
    );
  const supabase = await createClient();
  const turno = textParam((await searchParams).turno);
  const { data: sessions } = await supabase
    .from("cash_sessions")
    .select(
      "id, opened_at, opened_by, closed_at, closed_by, opening_cents, expected, counted, difference_cents, notes, currency",
    )
    .eq("property_id", desk.propertyId)
    .order("opened_at", { ascending: false })
    .limit(31);
  const all = sessions ?? [];
  const open = all.find((s) => !s.closed_at) ?? null;
  const shown = all.find((s) => s.id === turno && s.closed_at) ?? open;
  const people = [
    ...new Set(
      all
        .flatMap((s) => [s.opened_by, s.closed_by])
        .filter((x): x is string => !!x),
    ),
  ];
  const { data: profiles } = people.length
    ? await supabase
        .from("profiles")
        .select("user_id, full_name, email")
        .in("user_id", people)
    : { data: [] };
  const who = (id: string | null) => {
    const p = profiles?.find((x) => x.user_id === id);
    return p?.full_name || p?.email || "Sin registrar";
  };
  const expected =
    open && shown?.id === open.id
      ? cashRows(
          (
            await supabase.rpc("cash_session_expected", {
              p_session_id: open.id,
            })
          ).data,
        )
      : cashRows(shown?.expected);
  const { data: movements } = shown
    ? await fetchAllPages((a, b) =>
        supabase
          .from("cash_movements")
          .select(
            "id, kind, method, amount_cents, currency, description, created_at, payments(reservation_id, reservations(guests(display_name)))",
          )
          .eq("cash_session_id", shown.id)
          .order("id")
          .range(a, b),
      )
    : { data: [] };
  movements.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const counted = (shown?.counted ?? {}) as Record<string, number>;
  const hidden = { propertyId: desk.propertyId };
  const isOpen = shown && !shown.closed_at;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Caja y facturación" description={desk.propertyName} />
      <Tabs items={CASH_TABS} current="/caja" />
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-5">
          {!shown ? (
            <Section title="Abrir la caja" testId="cash-open">
              <ActionForm
                action={openCashAction}
                submit="Abrir caja"
                hidden={hidden}
                testId="open-cash-form"
              >
                <Field
                  label="Efectivo con el que arranca el turno"
                  htmlFor="opening"
                  hint="Contá la plata del cajón antes de empezar."
                >
                  <Input
                    id="opening"
                    name="opening"
                    inputMode="decimal"
                    required
                    placeholder="20.000"
                    className="sm:max-w-60"
                  />
                </Field>
              </ActionForm>
            </Section>
          ) : (
            <Section
              title={isOpen ? "Turno abierto" : "Reporte del turno"}
              aside={
                !isOpen && (
                  <Link
                    href="/caja"
                    className="text-sm underline underline-offset-2"
                  >
                    Volver a la caja actual
                  </Link>
                )
              }
              testId="cash-session"
            >
              <p className="text-sm text-muted-foreground">
                Abrió {who(shown.opened_by)} el{" "}
                {formatDateTime(shown.opened_at, desk.timezone)} con{" "}
                {formatMoney(Number(shown.opening_cents), cur(shown.currency))}.
                {shown.closed_at &&
                  ` Cerró ${who(shown.closed_by)} el ${formatDateTime(shown.closed_at, desk.timezone)}.`}
              </p>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-sm" data-testid="cash-expected">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1 font-medium">Medio</th>
                      <th className="py-1 text-right font-medium">
                        Registrado <ConfidenceBadge level="verified" />
                      </th>
                      {!isOpen && (
                        <>
                          <th className="py-1 text-right font-medium">
                            Contado
                          </th>
                          <th className="py-1 text-right font-medium">
                            Diferencia
                          </th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {expected.map((r) => (
                      <tr key={r.key}>
                        <td className="py-2">
                          {method(r.method)}
                          {r.currency !== shown.currency &&
                            ` (${r.currency === "USD" ? "dólares" : "pesos"})`}
                        </td>
                        <td className="py-2 text-right tabular-nums">
                          {formatMoney(r.cents, r.currency)}
                        </td>
                        {!isOpen && (
                          <>
                            <td className="py-2 text-right tabular-nums">
                              {formatMoney(
                                Number(counted[r.key] ?? 0),
                                r.currency,
                              )}
                            </td>
                            <td className="py-2 text-right tabular-nums">
                              {formatMoney(
                                Number(counted[r.key] ?? 0) - r.cents,
                                r.currency,
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {shown.notes && (
                <p className="mt-3 text-sm">
                  <strong>Nota:</strong> {shown.notes}
                </p>
              )}
            </Section>
          )}
          {shown && (
            <Section title="Movimientos" testId="cash-movements">
              {movements.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Todavía no hay movimientos. Los cobros se registran en la
                  cuenta de cada huésped, en Recepción.
                </p>
              ) : (
                <ul className="divide-y divide-border text-sm">
                  {movements.map((m) => {
                    const out = m.kind !== "payment_in" && m.kind !== "deposit";
                    return (
                      <li
                        key={m.id}
                        className="flex justify-between gap-3 py-2"
                      >
                        <span>
                          {MOVEMENT_KIND[m.kind]}
                          {m.payments?.reservation_id && (
                            <>
                              {" "}
                              de{" "}
                              <Link
                                className="underline-offset-2 hover:underline"
                                href={`/recepcion/${m.payments.reservation_id}`}
                              >
                                {m.payments.reservations?.guests
                                  ?.display_name ?? "un huésped"}
                              </Link>
                            </>
                          )}
                          <span className="block text-xs text-muted-foreground">
                            {method(m.method)} ·{" "}
                            {formatDateTime(m.created_at, desk.timezone)}
                            {m.description && ` · ${m.description}`}
                          </span>
                        </span>
                        <span className="whitespace-nowrap tabular-nums">
                          {formatMoney(
                            (out ? -1 : 1) * Number(m.amount_cents),
                            cur(m.currency),
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>
          )}
        </div>
        <div className="space-y-5">
          {isOpen && (
            <>
              <Section title="Retiro, ingreso o gasto">
                <ActionForm
                  action={movementAction}
                  submit="Anotar"
                  variant="outline"
                  hidden={hidden}
                  testId="movement-form"
                >
                  <Field label="Qué pasó" htmlFor="mv-kind">
                    <NativeSelect id="mv-kind" name="kind" className="w-full">
                      <NativeSelectOption value="withdrawal">
                        Retiro de efectivo
                      </NativeSelectOption>
                      <NativeSelectOption value="expense">
                        Gasto pagado con la caja
                      </NativeSelectOption>
                      <NativeSelectOption value="deposit">
                        Ingreso de efectivo
                      </NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Field label="Monto" htmlFor="mv-amount">
                    <Input
                      id="mv-amount"
                      name="amount"
                      inputMode="decimal"
                      required
                    />
                  </Field>
                  <Field label="Motivo" htmlFor="mv-desc">
                    <Input
                      id="mv-desc"
                      name="description"
                      required
                      maxLength={200}
                      placeholder="Ej. compra de pan"
                    />
                  </Field>
                </ActionForm>
              </Section>
              <Section title="Cerrar la caja" testId="cash-close">
                <ActionForm
                  action={closeCashAction}
                  submit="Cerrar caja"
                  hidden={{ ...hidden, sessionId: shown.id }}
                  confirm="Una vez cerrada no se puede volver a abrir. ¿Ya contaste todo?"
                  testId="close-cash-form"
                >
                  <p className="text-sm text-muted-foreground">
                    Contá el efectivo y fijate los totales en el posnet, el
                    banco y Mercado Pago.
                  </p>
                  {expected.map((r) => (
                    <Field
                      key={r.key}
                      label={`${method(r.method)}${r.currency !== shown.currency ? ` (${r.currency})` : ""}`}
                      htmlFor={`c-${r.key}`}
                    >
                      <Input
                        id={`c-${r.key}`}
                        name={`count-${r.key}`}
                        inputMode="decimal"
                        required
                        autoComplete="off"
                      />
                    </Field>
                  ))}
                  <Field
                    label="Nota (obligatoria si no coincide)"
                    htmlFor="notes"
                  >
                    <Input id="notes" name="notes" maxLength={500} />
                  </Field>
                </ActionForm>
              </Section>
            </>
          )}
          <Section title="Turnos anteriores" testId="cash-history">
            <ul className="divide-y divide-border text-sm">
              {all
                .filter((s) => s.closed_at)
                .map((s) => (
                  <li key={s.id}>
                    <Link
                      href={`/caja?turno=${s.id}`}
                      className="flex justify-between gap-2 py-2 hover:underline"
                    >
                      <span>{formatDateTime(s.closed_at!, desk.timezone)}</span>
                      <span
                        className={
                          Number(s.difference_cents)
                            ? "font-medium tabular-nums"
                            : "text-muted-foreground"
                        }
                      >
                        {Number(s.difference_cents)
                          ? `Dif. ${formatMoney(Number(s.difference_cents), cur(s.currency))}`
                          : "Sin diferencia"}
                      </span>
                    </Link>
                  </li>
                ))}
              {!all.some((s) => s.closed_at) && (
                <li className="py-2 text-muted-foreground">
                  Todavía no se cerró ninguno.
                </li>
              )}
            </ul>
          </Section>
        </div>
      </div>
    </div>
  );
}
