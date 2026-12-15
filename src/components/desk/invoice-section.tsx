// Facturas de una estadía: las emitidas, lo que falta facturar y el formulario.
import {
  invoiceAction,
  invoiceFollowupAction,
} from "@/app/(panel)/recepcion/actions";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  CUSTOMER_CONDITIONS,
  DOC_TYPES,
  INVOICE_LABEL,
  voucherNumber,
  type FiscalSettings,
  type InvoiceType,
} from "@/domain/pms/invoicing";
import { centsToInput, formatMoney, type Currency } from "@/lib/money";
import { ActionForm } from "./action-form";
import { Field, Fold, Section } from "./parts";

type Row = {
  id: string;
  invoice_type: string;
  point_of_sale: number;
  number: number | null;
  total_cents: number;
  status: string;
  error: string | null;
  simulated: boolean;
  environment: string;
  related_invoice_id: string | null;
  customer_name: string | null;
};

export function InvoiceSection({
  hidden,
  invoices,
  totalCents,
  currency,
  issuer,
  guestName,
  manager,
}: {
  hidden: { reservationId: string };
  invoices: Row[];
  totalCents: number;
  currency: Currency;
  issuer: FiscalSettings | null;
  guestName: string;
  manager: boolean;
}) {
  const live = invoices.filter((i) => i.status !== "failed");
  const left =
    totalCents -
    live.reduce(
      (n, i) =>
        n + (i.invoice_type.startsWith("NC") ? -i.total_cents : i.total_cents),
      0,
    );
  const credited = new Set(live.map((i) => i.related_invoice_id));
  return (
    <Section title="Factura" testId="invoices">
      {invoices.length > 0 && (
        <ul className="mb-4 divide-y divide-border rounded-lg border border-border text-sm">
          {invoices.map((i) => (
            <li
              key={i.id}
              className="space-y-2 px-3 py-2.5"
              data-testid="invoice-row"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  <span className="font-medium">
                    {INVOICE_LABEL[i.invoice_type as InvoiceType]}{" "}
                    {voucherNumber(i.point_of_sale, i.number)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {i.customer_name} ·{" "}
                    {i.status === "issued"
                      ? "Emitida"
                      : i.status === "failed"
                        ? "Rechazada"
                        : "Pendiente"}
                    {(i.simulated || i.environment !== "production") &&
                      " · sin validez fiscal"}
                  </span>
                </span>
                <span className="tabular-nums">
                  {formatMoney(i.total_cents, "ARS")}
                </span>
              </div>
              {i.error && i.status !== "issued" && (
                <p className="text-xs text-destructive">{i.error}</p>
              )}
              <div className="flex flex-wrap items-center gap-3">
                {i.status === "issued" && (
                  <a
                    href={`/caja/facturas/${i.id}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm underline underline-offset-2"
                    data-testid="invoice-pdf"
                  >
                    Ver PDF
                  </a>
                )}
                {i.status === "draft" && (
                  <ActionForm
                    action={invoiceFollowupAction}
                    submit="Reintentar"
                    size="sm"
                    variant="outline"
                    hidden={{ ...hidden, invoiceId: i.id, mode: "retry" }}
                  />
                )}
                {manager &&
                  i.status === "issued" &&
                  !i.related_invoice_id &&
                  !credited.has(i.id) && (
                    <ActionForm
                      action={invoiceFollowupAction}
                      submit="Anular con nota de crédito"
                      size="sm"
                      variant="ghost"
                      hidden={{ ...hidden, invoiceId: i.id, mode: "credit" }}
                      confirm="Se emite una nota de crédito por el total. No se puede deshacer."
                      testId="credit-note"
                    />
                  )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {currency !== "ARS" ? (
        <p className="text-sm text-muted-foreground">
          Por ahora se factura solo en pesos. Esta estadía está en dólares.
        </p>
      ) : !issuer ? (
        <p className="text-sm text-muted-foreground">
          Faltan los datos fiscales del alojamiento. Los carga el dueño o
          encargado en Caja, Facturas.
        </p>
      ) : left <= 0 ? (
        <p className="text-sm text-muted-foreground">
          La estadía está facturada por completo.
        </p>
      ) : (
        <Fold
          title={`Emitir factura (faltan ${formatMoney(left, "ARS")})`}
          testId="new-invoice"
        >
          <ActionForm
            action={invoiceAction}
            submit="Emitir factura"
            hidden={hidden}
            testId="invoice-form"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Condición frente al IVA" htmlFor="inv-cond">
                <NativeSelect id="inv-cond" name="condition" className="w-full">
                  {Object.entries(CUSTOMER_CONDITIONS).map(([k, v]) => (
                    <NativeSelectOption key={k} value={k}>
                      {v}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Nombre o razón social" htmlFor="inv-name">
                <Input
                  id="inv-name"
                  name="name"
                  maxLength={120}
                  defaultValue={guestName}
                />
              </Field>
              <Field label="Documento" htmlFor="inv-doc">
                <NativeSelect
                  id="inv-doc"
                  name="docType"
                  className="w-full"
                  defaultValue="99"
                >
                  {([99, 96, 80, 94] as const).map((k) => (
                    <NativeSelectOption key={k} value={String(k)}>
                      {DOC_TYPES[k]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field label="Número" htmlFor="inv-num">
                <Input
                  id="inv-num"
                  name="docNumber"
                  maxLength={20}
                  placeholder="Solo si elegiste documento"
                />
              </Field>
              <Field label="Total a facturar" htmlFor="inv-total">
                <Input
                  key={left}
                  id="inv-total"
                  name="total"
                  inputMode="decimal"
                  required
                  defaultValue={centsToInput(left)}
                />
              </Field>
            </div>
          </ActionForm>
        </Fold>
      )}
    </Section>
  );
}
