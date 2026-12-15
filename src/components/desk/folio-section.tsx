// Cuenta del huésped: renglones por cuenta, saldo y formularios de consumo, cobro, ajuste y división.
import { ConfidenceBadge } from "@/components/metrics/confidence-badge";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  chargeAction,
  paymentAction,
  splitAction,
} from "@/app/(panel)/recepcion/actions";
import { ITEM_KIND, PAYMENT_METHODS } from "@/domain/pms/folio";
import { formatDate, formatDateTime } from "@/lib/dates";
import { centsToInput, formatMoney, type Currency } from "@/lib/money";
import { ActionForm } from "./action-form";
import { Field, Fold, Section } from "./parts";

type Folio = {
  id: string;
  kind: string;
  label: string | null;
  status: string;
  balance_cents: number;
  folio_items: {
    id: string;
    kind: string;
    description: string;
    quantity: number;
    amount_cents: number;
    posted_for: string | null;
    created_at: string;
    reason: string | null;
    method: string | null;
  }[];
};

export function FolioSection({
  hidden,
  currency,
  totals,
  folios,
  canCharge,
  canAdjust,
  canPay,
  cashOpen,
  manager,
}: {
  hidden: { reservationId: string };
  currency: Currency;
  totals: {
    total: number;
    paid: number;
    balance: number;
    room: number;
    extras: number;
  };
  folios: Folio[];
  canCharge: boolean;
  canAdjust: boolean;
  canPay: boolean;
  cashOpen: boolean;
  /** Descontar y devolver plata: solo dueño o encargado. */
  manager: boolean;
}) {
  const split = folios.length > 1;
  const name = (f: Folio) => f.label ?? "Cuenta principal";
  const folioSelect = (id: string) =>
    split && (
      <Field label="Cuenta" htmlFor={id}>
        <NativeSelect id={id} name="folioId" className="w-full">
          {folios.map((f) => (
            <NativeSelectOption key={f.id} value={f.id}>
              {name(f)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
    );
  const methods = Object.entries(PAYMENT_METHODS).map(([k, v]) => (
    <NativeSelectOption key={k} value={k}>
      {v}
    </NativeSelectOption>
  ));
  const main = folios.find((f) => f.kind === "main");
  const movable = (main?.folio_items ?? []).filter(
    (i) => !["payment", "refund", "adjustment"].includes(i.kind),
  );

  return (
    <Section
      title="Cuenta"
      testId="folio"
      aside={<ConfidenceBadge level="verified" />}
    >
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        {(
          [
            ["Alojamiento", totals.room, ""],
            ["Extras y consumos", totals.extras, ""],
            ["Pagado", totals.paid, "folio-paid"],
            [
              totals.balance < 0 ? "A favor del huésped" : "Saldo",
              Math.abs(totals.balance),
              "folio-balance",
            ],
          ] as const
        ).map(([k, v, t]) => (
          <div key={k}>
            <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
              {k}
            </dt>
            <dd
              className="mt-0.5 font-medium tabular-nums"
              data-testid={t || undefined}
            >
              {formatMoney(v, currency)}
            </dd>
          </div>
        ))}
      </dl>

      {folios.map((f) => (
        <div key={f.id} className="mt-5">
          {split && (
            <p className="mb-1 flex justify-between text-sm font-medium">
              <span>{name(f)}</span>
              <span className="tabular-nums">
                {formatMoney(f.balance_cents, currency)}
              </span>
            </p>
          )}
          <ul
            className="divide-y divide-border rounded-lg border border-border text-sm"
            data-testid="folio-items"
          >
            {f.folio_items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3 px-3 py-2">
                <span className="min-w-0">
                  {i.quantity !== 1 && `${i.quantity} × `}
                  {i.description}
                  <span className="block text-xs text-muted-foreground">
                    {i.method ?? ITEM_KIND[i.kind] ?? i.kind} ·{" "}
                    {i.kind === "room_night" && i.posted_for
                      ? formatDate(`${i.posted_for}T12:00:00Z`)
                      : formatDateTime(i.created_at)}
                    {i.reason && ` · ${i.reason}`}
                  </span>
                </span>
                <span
                  className={`whitespace-nowrap tabular-nums ${i.amount_cents < 0 ? "text-success" : ""}`}
                >
                  {formatMoney(i.amount_cents, currency)}
                </span>
              </li>
            ))}
            {f.folio_items.length === 0 && (
              <li className="px-3 py-2 text-muted-foreground">
                Sin movimientos todavía.
              </li>
            )}
          </ul>
        </div>
      ))}
      {folios.length === 0 && (
        <p className="mt-4 text-sm text-muted-foreground">
          La cuenta se abre con el primer cobro, el primer consumo o el
          check-in. Cada noche se carga sola en el cierre diario.
        </p>
      )}

      <div className="mt-5 space-y-2">
        {canPay && totals.balance > 0 && (
          <Fold title="Cobrar" testId="pay" open>
            <ActionForm
              action={paymentAction}
              submit="Registrar cobro"
              hidden={hidden}
              testId="payment-form"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Monto" htmlFor="pay-amount">
                  <Input
                    key={totals.balance}
                    id="pay-amount"
                    name="amount"
                    inputMode="decimal"
                    required
                    defaultValue={centsToInput(totals.balance)}
                  />
                </Field>
                <Field
                  label="Medio de pago"
                  htmlFor="pay-method"
                  hint={
                    cashOpen
                      ? undefined
                      : "No hay caja abierta: abrila en Caja para cobrar en efectivo."
                  }
                >
                  <NativeSelect
                    id="pay-method"
                    name="method"
                    className="w-full"
                    defaultValue={cashOpen ? "cash" : "transfer"}
                  >
                    {methods}
                  </NativeSelect>
                </Field>
                {folioSelect("pay-folio")}
                <Field label="Detalle (opcional)" htmlFor="pay-detail">
                  <Input
                    id="pay-detail"
                    name="detail"
                    maxLength={200}
                    placeholder="Ej. cupón 1234"
                  />
                </Field>
              </div>
            </ActionForm>
          </Fold>
        )}
        {canCharge && (
          <Fold title="Cargar consumo o extra" testId="charge">
            <ActionForm
              action={chargeAction}
              submit="Cargar en la cuenta"
              hidden={hidden}
              testId="charge-form"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Qué" htmlFor="ch-desc">
                  <Input
                    id="ch-desc"
                    name="description"
                    required
                    maxLength={200}
                    placeholder="Ej. cerveza artesanal"
                  />
                </Field>
                <Field label="Tipo" htmlFor="ch-kind">
                  <NativeSelect id="ch-kind" name="kind" className="w-full">
                    <NativeSelectOption value="consumption">
                      Consumo (bar, frigobar)
                    </NativeSelectOption>
                    <NativeSelectOption value="extra">
                      Extra o servicio
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field label="Cantidad" htmlFor="ch-qty">
                  <Input
                    id="ch-qty"
                    name="quantity"
                    type="number"
                    min={1}
                    max={999}
                    defaultValue={1}
                    required
                  />
                </Field>
                <Field label="Precio por unidad" htmlFor="ch-price">
                  <Input
                    id="ch-price"
                    name="price"
                    inputMode="decimal"
                    required
                    placeholder="5.000"
                  />
                </Field>
                {folioSelect("ch-folio")}
              </div>
            </ActionForm>
          </Fold>
        )}
        {canAdjust && (
          <Fold title="Ajustar la cuenta" testId="adjust">
            <ActionForm
              action={chargeAction}
              submit="Guardar ajuste"
              variant="outline"
              hidden={{ ...hidden, kind: "adjustment" }}
              testId="adjust-form"
            >
              <p className="text-sm text-muted-foreground">
                Nada se borra: un error se corrige con un ajuste que queda a la
                vista con tu usuario.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Sentido" htmlFor="adj-dir">
                  <NativeSelect
                    id="adj-dir"
                    name="direction"
                    className="w-full"
                  >
                    {manager && (
                      <NativeSelectOption value="discount">
                        Restar de la cuenta
                      </NativeSelectOption>
                    )}
                    <NativeSelectOption value="add">
                      Sumar a la cuenta
                    </NativeSelectOption>
                  </NativeSelect>
                </Field>
                <Field label="Monto" htmlFor="adj-price">
                  <Input
                    id="adj-price"
                    name="price"
                    inputMode="decimal"
                    required
                  />
                </Field>
                <Field label="Motivo" htmlFor="adj-reason">
                  <Input
                    id="adj-reason"
                    name="reason"
                    required
                    maxLength={300}
                  />
                </Field>
                {folioSelect("adj-folio")}
              </div>
            </ActionForm>
          </Fold>
        )}
        {canCharge && totals.balance > 0 && (
          <Fold title="Dividir la cuenta" testId="split">
            <ActionForm
              action={splitAction}
              submit="Dividir"
              variant="outline"
              hidden={hidden}
              testId="split-form"
            >
              <Field label="A nombre de" htmlFor="sp-label">
                <Input
                  id="sp-label"
                  name="label"
                  required
                  maxLength={80}
                  placeholder="Ej. la empresa, la otra pareja"
                />
              </Field>
              {movable.length > 0 && (
                <fieldset className="space-y-1 text-sm">
                  <legend className="font-medium">Renglones que paga</legend>
                  {movable.map((i) => (
                    <label key={i.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        name="item"
                        value={i.id}
                        className="size-4"
                      />
                      {i.description} ({formatMoney(i.amount_cents, currency)})
                    </label>
                  ))}
                </fieldset>
              )}
              <Field
                label="Además, un monto fijo (opcional)"
                htmlFor="sp-amount"
              >
                <Input
                  id="sp-amount"
                  name="amount"
                  inputMode="decimal"
                  className="sm:max-w-52"
                />
              </Field>
            </ActionForm>
          </Fold>
        )}
        {manager && totals.paid > 0 && (
          <Fold title="Devolver plata" testId="refund">
            <ActionForm
              action={paymentAction}
              submit="Registrar devolución"
              variant="outline"
              hidden={{ ...hidden, refund: "1" }}
              confirm="Queda anotado como salida de plata. La transferencia o el efectivo lo das vos."
              testId="refund-form"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Monto" htmlFor="rf-amount">
                  <Input
                    key={totals.balance}
                    id="rf-amount"
                    name="amount"
                    inputMode="decimal"
                    required
                    defaultValue={
                      totals.balance < 0 ? centsToInput(-totals.balance) : ""
                    }
                  />
                </Field>
                <Field label="Cómo la devolvés" htmlFor="rf-method">
                  <NativeSelect id="rf-method" name="method" className="w-full">
                    {methods}
                  </NativeSelect>
                </Field>
                <Field label="Motivo" htmlFor="rf-detail">
                  <Input
                    id="rf-detail"
                    name="detail"
                    required
                    maxLength={200}
                  />
                </Field>
                {folioSelect("rf-folio")}
              </div>
            </ActionForm>
          </Fold>
        )}
      </div>
    </Section>
  );
}
