// Comprobante en PDF con los datos que pide ARCA y su QR. Si no es de producción lleva la leyenda
// "SIN VALIDEZ FISCAL" cruzada.
import "server-only";
import { degrees, rgb } from "pdf-lib";
import QRCode from "qrcode";
import {
  arcaQrUrl,
  CUSTOMER_CONDITIONS,
  DOC_TYPES,
  INVOICE_LABEL,
  VAT_CONDITIONS,
  VOUCHER_CODE,
  voucherNumber,
  type CustomerCondition,
  type DocType,
  type FiscalSettings,
  type InvoiceType,
} from "@/domain/pms/invoicing";
import { formatDate, toLocalDateString } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { newPdf } from "@/lib/pdf";
import type { Database } from "@/lib/supabase/database.types";

type Invoice = Database["public"]["Tables"]["invoices"]["Row"];
const day = (d: string | null) => (d ? formatDate(`${d}T12:00:00Z`) : "");

export async function invoicePdf(
  i: Invoice,
  issuer: FiscalSettings,
  lines: string[],
  related: string | null,
): Promise<Uint8Array> {
  const type = i.invoice_type as InvoiceType;
  const letter = type.slice(-1);
  const number = voucherNumber(
    i.point_of_sale,
    i.number === null ? null : Number(i.number),
  );
  const { doc, bold, write } = await newPdf(`${INVOICE_LABEL[type]} ${number}`);
  const page = doc.addPage([595, 842]);
  const [L, R] = [48, 547];
  const line = (y: number) =>
    page.drawLine({
      start: { x: L, y },
      end: { x: R, y },
      thickness: 0.7,
      color: rgb(0.7, 0.67, 0.62),
    });
  const fiscal = i.environment === "production" && !i.simulated;
  if (!fiscal)
    page.drawText("SIN VALIDEZ FISCAL", {
      x: 95,
      y: 250,
      size: 52,
      font: bold,
      rotate: degrees(48),
      color: rgb(0.85, 0.3, 0.2),
      opacity: 0.18,
    });

  page.drawRectangle({
    x: 279,
    y: 752,
    width: 36,
    height: 40,
    borderWidth: 1,
    borderColor: rgb(0.13, 0.12, 0.1),
  });
  write(page, letter, 290, 768, { size: 20, bold: true });
  write(page, `Cód. ${String(VOUCHER_CODE[type]).padStart(2, "0")}`, 283, 757, {
    size: 7,
  });
  write(page, issuer.razon_social, L, 780, {
    size: 13,
    bold: true,
    width: 215,
  });
  write(page, issuer.domicilio || "Domicilio sin cargar", L, 764, {
    size: 8,
    soft: true,
    width: 215,
  });
  write(page, VAT_CONDITIONS[issuer.iva], L, 752, { size: 8, soft: true });
  write(page, INVOICE_LABEL[type], 335, 780, { size: 13, bold: true });
  write(page, `N° ${number}`, 335, 764);
  write(
    page,
    `Fecha: ${i.issued_at ? day(toLocalDateString(i.issued_at)) : ""}`,
    335,
    751,
    { size: 9 },
  );
  write(page, `CUIT: ${issuer.cuit}`, 335, 738, { size: 9 });
  write(page, `Ingresos Brutos: ${issuer.iibb || "sin cargar"}`, 335, 726, {
    size: 8,
    soft: true,
  });
  write(
    page,
    `Inicio de actividades: ${day(issuer.inicio_actividades || null) || "sin cargar"}`,
    335,
    715,
    { size: 8, soft: true },
  );
  line(704);

  const doctype = (i.customer_doc_type ?? 99) as DocType;
  write(page, i.customer_name || "Consumidor final", L, 686, {
    bold: true,
    width: 480,
  });
  write(
    page,
    `${DOC_TYPES[doctype]}${i.customer_tax_id ? `: ${i.customer_tax_id}` : ""}`,
    L,
    672,
    { size: 9 },
  );
  write(
    page,
    `Condición frente al IVA: ${CUSTOMER_CONDITIONS[(i.customer_tax_condition ?? "consumidor_final") as CustomerCondition]}`,
    250,
    672,
    { size: 9 },
  );
  write(
    page,
    `Servicio del ${day(i.service_from)} al ${day(i.service_to)}`,
    L,
    658,
    { size: 9 },
  );
  if (related)
    write(page, `Comprobante asociado: ${related}`, 250, 658, { size: 9 });
  line(646);

  lines.forEach((l, n) => write(page, l, L, 626 - n * 14, { width: 380 }));
  write(
    page,
    formatMoney(Number(i.total_cents), "ARS", { cents: "always" }),
    R,
    626,
    { right: true },
  );
  let y = 560;
  line(y + 18);
  const sum = (label: string, cents: number, strong = false) => {
    write(page, label, 340, y, { bold: strong });
    write(page, formatMoney(cents, "ARS", { cents: "always" }), R, y, {
      right: true,
      bold: strong,
    });
    y -= 16;
  };
  if (letter === "A") {
    sum("Neto gravado", Number(i.net_cents));
    sum("IVA 21%", Number(i.vat_cents));
  }
  sum("Total", Number(i.total_cents), true);
  if (letter === "B") {
    // Ley 27.743: el IVA contenido se le informa al consumidor final.
    write(
      page,
      "Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)",
      L,
      y - 6,
      { size: 8, bold: true },
    );
    write(
      page,
      `IVA contenido: ${formatMoney(Number(i.vat_cents), "ARS", { cents: "always" })}`,
      L,
      y - 18,
      { size: 8 },
    );
  }

  if (i.cae && i.number !== null && i.issued_at) {
    const url = arcaQrUrl({
      date: toLocalDateString(i.issued_at),
      cuit: issuer.cuit,
      pointOfSale: i.point_of_sale,
      type,
      number: Number(i.number),
      totalCents: Number(i.total_cents),
      docType: doctype,
      docNumber: i.customer_tax_id ?? "",
      cae: i.cae,
    });
    const png = await doc.embedPng(
      await QRCode.toBuffer(url, { margin: 0, width: 300 }),
    );
    page.drawImage(png, { x: L, y: 60, width: 96, height: 96 });
    write(page, `CAE N°: ${i.cae}`, R, 130, { right: true, bold: true });
    write(page, `Vencimiento del CAE: ${day(i.cae_due_date)}`, R, 115, {
      right: true,
    });
  }
  if (!fiscal)
    write(
      page,
      i.simulated
        ? "Comprobante simulado: no pasó por ARCA. Sin validez fiscal."
        : "Emitido en homologación de ARCA (prueba). Sin validez fiscal.",
      R,
      95,
      { right: true, size: 8, soft: true },
    );
  return doc.save();
}
