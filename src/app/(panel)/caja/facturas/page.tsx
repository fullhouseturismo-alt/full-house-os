// Facturas emitidas y datos fiscales del alojamiento.
import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/desk/action-form";
import { CASH_TABS, Field, Fold, Section, Tabs } from "@/components/desk/parts";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/panel/page-header";
import { Input } from "@/components/ui/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  fiscalSettings,
  INVOICE_LABEL,
  VAT_CONDITIONS,
  voucherNumber,
  type InvoiceType,
} from "@/domain/pms/invoicing";
import { getPanelContext } from "@/lib/auth";
import { formatDateTime } from "@/lib/dates";
import { getDesk, NO_DESK } from "@/lib/desk";
import { formatMoney } from "@/lib/money";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { fiscalAction } from "../actions";

export const metadata: Metadata = { title: "Facturas" };
const STATUS: Record<string, string> = {
  issued: "Emitida",
  draft: "Pendiente",
  failed: "Rechazada",
};

export default async function FacturasPage() {
  const ctx = await getPanelContext();
  const desk = ctx.current && (await getDesk(ctx.current.id));
  if (!desk) return <EmptyState title="Facturas" description={NO_DESK} />;
  const supabase = await createClient();
  const [{ data }, { data: cert }] = await Promise.all([
    supabase
      .from("invoices")
      .select(
        "id, invoice_type, point_of_sale, number, customer_name, total_cents, status, simulated, environment, created_at, reservation_id",
      )
      .eq("property_id", desk.propertyId)
      .order("created_at", { ascending: false })
      .limit(200),
    createServiceClient()
      .from("integrations")
      .select("status")
      .eq("org_id", desk.orgId)
      .eq("property_id", desk.propertyId)
      .eq("provider", "afipsdk")
      .maybeSingle(),
  ]);
  const invoices = data ?? [];
  const f = fiscalSettings(desk.rawSettings);
  const connected = !!process.env.AFIPSDK_ACCESS_TOKEN;
  const real =
    connected &&
    process.env.ARCA_MODE === "production" &&
    f?.ambiente === "production";
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Caja y facturación"
        description="Las facturas se emiten desde la estadía, en Recepción."
      />
      <Tabs items={CASH_TABS} current="/caja/facturas" />
      {!real && (
        <p
          className="mt-5 rounded-lg bg-warning/25 px-4 py-2 text-sm"
          data-testid="invoice-mode"
        >
          {connected
            ? "Modo de prueba de ARCA (homologación)."
            : "Facturación simulada: todavía no está conectada con ARCA."}{" "}
          Los comprobantes no tienen validez fiscal.
        </p>
      )}
      <Section title="Comprobantes" className="mt-5">
        {invoices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Todavía no se emitió ninguno.
          </p>
        ) : (
          <ul
            className="divide-y divide-border text-sm"
            data-testid="invoice-list"
          >
            {invoices.map((i) => (
              <li
                key={i.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5"
              >
                <span>
                  <span className="font-medium">
                    {INVOICE_LABEL[i.invoice_type as InvoiceType]}{" "}
                    {voucherNumber(
                      i.point_of_sale,
                      i.number === null ? null : Number(i.number),
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {i.customer_name} ·{" "}
                    {formatDateTime(i.created_at, desk.timezone)} ·{" "}
                    {STATUS[i.status]}
                    {(i.simulated || i.environment !== "production") &&
                      " · sin validez fiscal"}
                  </span>
                </span>
                <span className="flex items-center gap-4">
                  {i.reservation_id && (
                    <Link
                      href={`/recepcion/${i.reservation_id}`}
                      className="underline underline-offset-2"
                    >
                      Estadía
                    </Link>
                  )}
                  {i.status === "issued" && (
                    <a
                      href={`/caja/facturas/${i.id}/pdf`}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2"
                    >
                      PDF
                    </a>
                  )}
                  <span className="tabular-nums">
                    {formatMoney(Number(i.total_cents), "ARS")}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {desk.manager && (
        <Section title="Datos fiscales" className="mt-5" testId="fiscal">
          <p className="text-sm text-muted-foreground">
            {f
              ? `${f.razon_social}, CUIT ${f.cuit}. ${VAT_CONDITIONS[f.iva]}, punto de venta ${f.punto_venta}.`
              : "Sin cargar. Pedíselos a tu contador."}{" "}
            {cert?.status === "active"
              ? "Certificado de ARCA cargado."
              : "Sin certificado de ARCA."}
          </p>
          <div className="mt-3">
            <Fold
              title={f ? "Cambiar los datos" : "Cargar los datos"}
              testId="fiscal-fold"
            >
              <ActionForm
                keep
                action={fiscalAction}
                submit="Guardar datos fiscales"
                hidden={{ propertyId: desk.propertyId }}
                testId="fiscal-form"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Razón social" htmlFor="rs">
                    <Input
                      id="rs"
                      name="razon_social"
                      required
                      maxLength={120}
                      defaultValue={f?.razon_social}
                    />
                  </Field>
                  <Field label="CUIT" htmlFor="cuit">
                    <Input
                      id="cuit"
                      name="cuit"
                      required
                      maxLength={13}
                      defaultValue={f?.cuit}
                      placeholder="30-12345678-9"
                    />
                  </Field>
                  <Field label="Condición frente al IVA" htmlFor="iva">
                    <NativeSelect
                      id="iva"
                      name="iva"
                      className="w-full"
                      defaultValue={f?.iva}
                    >
                      {Object.entries(VAT_CONDITIONS).map(([k, v]) => (
                        <NativeSelectOption key={k} value={k}>
                          {v}
                        </NativeSelectOption>
                      ))}
                    </NativeSelect>
                  </Field>
                  <Field
                    label="Punto de venta"
                    htmlFor="pv"
                    hint="Tiene que ser uno habilitado para web services."
                  >
                    <Input
                      id="pv"
                      name="punto_venta"
                      type="number"
                      min={1}
                      max={99998}
                      required
                      defaultValue={f?.punto_venta}
                    />
                  </Field>
                  <Field label="Domicilio comercial" htmlFor="dom">
                    <Input
                      id="dom"
                      name="domicilio"
                      maxLength={200}
                      defaultValue={f?.domicilio}
                    />
                  </Field>
                  <Field label="Ingresos Brutos" htmlFor="iibb">
                    <Input
                      id="iibb"
                      name="iibb"
                      maxLength={40}
                      defaultValue={f?.iibb}
                    />
                  </Field>
                  <Field label="Inicio de actividades" htmlFor="ini">
                    <Input
                      id="ini"
                      name="inicio_actividades"
                      type="date"
                      defaultValue={f?.inicio_actividades}
                    />
                  </Field>
                  <Field
                    label="Modo"
                    htmlFor="amb"
                    hint="Facturar de verdad también necesita el certificado y que Full House lo habilite."
                  >
                    <NativeSelect
                      id="amb"
                      name="ambiente"
                      className="w-full"
                      defaultValue={f?.ambiente ?? "homologation"}
                    >
                      <NativeSelectOption value="homologation">
                        Prueba (homologación)
                      </NativeSelectOption>
                      <NativeSelectOption value="production">
                        Facturar de verdad
                      </NativeSelectOption>
                    </NativeSelect>
                  </Field>
                  <Field label="Certificado (.crt)" htmlFor="cert">
                    <Input
                      id="cert"
                      name="cert"
                      type="file"
                      accept=".crt,.pem,.cer"
                    />
                  </Field>
                  <Field
                    label="Clave privada (.key)"
                    htmlFor="key"
                    hint="Los genera tu contador. Se guardan cifrados y no se pueden volver a descargar."
                  >
                    <Input id="key" name="key" type="file" accept=".key,.pem" />
                  </Field>
                </div>
              </ActionForm>
            </Fold>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">
            Comprobantes para turistas extranjeros (reintegro de IVA): apagados
            hasta que los valide el contador.
          </p>
        </Section>
      )}
    </div>
  );
}
