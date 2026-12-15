// Factura electrónica: qué letra corresponde, cómo se separa el IVA y qué se le manda a ARCA.
// Todo lo que se emite sale de la cuenta del huésped y nunca supera el total de la estadía.
import { z } from "zod";

export const VAT_CONDITIONS = {
  responsable_inscripto: "Responsable inscripto",
  monotributo: "Monotributo",
  exento: "Exento",
} as const;
export type IssuerCondition = keyof typeof VAT_CONDITIONS;

export const CUSTOMER_CONDITIONS = {
  consumidor_final: "Consumidor final",
  responsable_inscripto: "Responsable inscripto",
  monotributo: "Monotributo",
  exento: "Exento",
  cliente_exterior: "Cliente del exterior",
} as const;
export type CustomerCondition = keyof typeof CUSTOMER_CONDITIONS;

/** Códigos de ARCA para la condición frente al IVA de quien recibe la factura. */
const RECEIVER_CODE: Record<CustomerCondition, number> = {
  responsable_inscripto: 1,
  exento: 4,
  consumidor_final: 5,
  monotributo: 6,
  cliente_exterior: 9,
};

export type InvoiceType = "A" | "B" | "C" | "NC_A" | "NC_B" | "NC_C";
export const VOUCHER_CODE: Record<InvoiceType, number> = { A: 1, NC_A: 3, B: 6, NC_B: 8, C: 11, NC_C: 13 };
export const INVOICE_LABEL: Record<InvoiceType, string> = {
  A: "Factura A",
  B: "Factura B",
  C: "Factura C",
  NC_A: "Nota de crédito A",
  NC_B: "Nota de crédito B",
  NC_C: "Nota de crédito C",
};
export const DOC_TYPES = { 80: "CUIT", 96: "DNI", 94: "Pasaporte", 99: "Sin identificar" } as const;
export type DocType = keyof typeof DOC_TYPES;

/** Desde este total, ARCA exige identificar al consumidor final. Lo confirma el contador. */
export const IDENTIFY_FROM_CENTS = 10_000_000_00;

export const FiscalSettings = z.object({
  razon_social: z.string().trim().min(1),
  cuit: z.string(),
  iva: z.enum(["responsable_inscripto", "monotributo", "exento"]),
  punto_venta: z.number().int().min(1).max(99998),
  ambiente: z.enum(["homologation", "production"]).catch("homologation").default("homologation"),
  domicilio: z.string().catch("").default(""),
  iibb: z.string().catch("").default(""),
  inicio_actividades: z.string().catch("").default(""),
});
export type FiscalSettings = z.infer<typeof FiscalSettings>;

export function fiscalSettings(settings: unknown): FiscalSettings | null {
  const raw = settings && typeof settings === "object" ? (settings as Record<string, unknown>).fiscal : null;
  const r = FiscalSettings.safeParse(raw);
  return r.success ? r.data : null;
}

export const onlyDigits = (v: string) => v.replace(/\D/g, "");

/** Dígito verificador del CUIT. */
export function validCuit(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11) return false;
  const w = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = w.reduce((n, k, i) => n + k * Number(d[i]), 0);
  const mod = 11 - (sum % 11);
  return Number(d[10]) === (mod === 11 ? 0 : mod === 10 ? 9 : mod);
}

export function invoiceLetter(issuer: IssuerCondition, customer: CustomerCondition): "A" | "B" | "C" {
  if (issuer !== "responsable_inscripto") return "C";
  return customer === "responsable_inscripto" || customer === "monotributo" ? "A" : "B";
}

/** El precio ya incluye el IVA (21%). La factura C no lo discrimina. */
export function splitVat(totalCents: number, letter: "A" | "B" | "C"): { netCents: number; vatCents: number } {
  if (letter === "C") return { netCents: totalCents, vatCents: 0 };
  const netCents = Math.round(totalCents / 1.21);
  return { netCents, vatCents: totalCents - netCents };
}

export type Customer = { name: string; condition: CustomerCondition; docType: DocType; docNumber: string };

/** Devuelve el problema en criollo, o null si los datos alcanzan. */
export function customerProblem(c: Customer, issuer: IssuerCondition, totalCents: number): string | null {
  const letter = invoiceLetter(issuer, c.condition);
  const needsCuit = letter === "A" || c.condition === "responsable_inscripto" || c.condition === "monotributo";
  if (needsCuit && c.docType !== 80) return "Para esa condición frente al IVA hace falta el CUIT.";
  if (c.docType === 80 && !validCuit(c.docNumber)) return "El CUIT no es válido. Revisá los números.";
  if (c.docType === 96 && !/^\d{7,8}$/.test(onlyDigits(c.docNumber))) return "El DNI tiene que tener 7 u 8 números.";
  if (c.docType === 94 && c.docNumber.trim().length < 4) return "Completá el número de pasaporte.";
  if (c.docType !== 99 && !c.name.trim()) return "Completá el nombre o la razón social.";
  if (c.docType === 99 && totalCents >= IDENTIFY_FROM_CENTS) return "Por el monto, ARCA pide identificar al huésped con DNI, pasaporte o CUIT.";
  return null;
}

export type VoucherInput = {
  type: InvoiceType;
  pointOfSale: number;
  number: number;
  date: string;
  serviceFrom: string;
  serviceTo: string;
  docType: number;
  docNumber: string;
  customer: CustomerCondition;
  netCents: number;
  vatCents: number;
  totalCents: number;
  related?: { type: InvoiceType; pointOfSale: number; number: number } | null;
};

const compact = (d: string) => Number(d.replaceAll("-", ""));
const pesos = (c: number) => Math.round(c) / 100;

/** Pedido a ARCA (servicio wsfe, concepto 2: servicios). */
export function voucherRequest(v: VoucherInput): Record<string, unknown> {
  const isC = v.type === "C" || v.type === "NC_C";
  return {
    CantReg: 1,
    PtoVta: v.pointOfSale,
    CbteTipo: VOUCHER_CODE[v.type],
    Concepto: 2,
    DocTipo: v.docType,
    DocNro: v.docType === 99 ? 0 : Number(onlyDigits(v.docNumber)) || 0,
    CbteDesde: v.number,
    CbteHasta: v.number,
    CbteFch: compact(v.date),
    FchServDesde: compact(v.serviceFrom),
    FchServHasta: compact(v.serviceTo),
    FchVtoPago: compact(v.date),
    ImpTotal: pesos(v.totalCents),
    ImpTotConc: 0,
    ImpNeto: pesos(v.netCents),
    ImpOpEx: 0,
    ImpIVA: pesos(v.vatCents),
    ImpTrib: 0,
    MonId: "PES",
    MonCotiz: 1,
    CondicionIVAReceptorId: RECEIVER_CODE[v.customer],
    ...(isC ? {} : { Iva: [{ Id: 5, BaseImp: pesos(v.netCents), Importe: pesos(v.vatCents) }] }),
    ...(v.related
      ? { CbtesAsoc: [{ Tipo: VOUCHER_CODE[v.related.type], PtoVta: v.related.pointOfSale, Nro: v.related.number }] }
      : {}),
  };
}

/** Dirección que va en el QR obligatorio de la factura. */
export function arcaQrUrl(q: {
  date: string; cuit: string; pointOfSale: number; type: InvoiceType; number: number; totalCents: number;
  docType: number; docNumber: string; cae: string;
}): string {
  const data = {
    ver: 1,
    fecha: q.date,
    cuit: Number(onlyDigits(q.cuit)),
    ptoVta: q.pointOfSale,
    tipoCmp: VOUCHER_CODE[q.type],
    nroCmp: q.number,
    importe: pesos(q.totalCents),
    moneda: "PES",
    ctz: 1,
    tipoDocRec: q.docType,
    nroDocRec: Number(onlyDigits(q.docNumber)) || 0,
    tipoCodAut: "E",
    codAut: Number(q.cae),
  };
  return `https://www.afip.gob.ar/fe/qr/?p=${Buffer.from(JSON.stringify(data)).toString("base64")}`;
}

/** "0001-00000042" */
export const voucherNumber = (pos: number, n: number | null) =>
  `${String(pos).padStart(4, "0")}-${n === null ? "--------" : String(n).padStart(8, "0")}`;
