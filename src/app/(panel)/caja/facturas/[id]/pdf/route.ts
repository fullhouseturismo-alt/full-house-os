// PDF de un comprobante. La lectura pasa por RLS: solo quien ve la caja de ese hotel.
import {
  fiscalSettings,
  INVOICE_LABEL,
  voucherNumber,
  type InvoiceType,
} from "@/domain/pms/invoicing";
import { invoicePdf } from "@/integrations/afipsdk/pdf";
import { attachment } from "@/lib/pdf";
import { createClient } from "@/lib/supabase/server";

export async function GET(
  _: Request,
  { params }: RouteContext<"/caja/facturas/[id]/pdf">,
) {
  const { id } = await params;
  const none = new Response("No disponible", { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return none;
  const supabase = await createClient();
  const { data: i } = await supabase
    .from("invoices")
    .select("*")
    .eq("id", id)
    .eq("status", "issued")
    .maybeSingle();
  if (!i) return none;
  // Los datos del emisor quedan guardados con cada comprobante, aunque después cambien.
  const raw = (i.raw ?? {}) as Record<string, unknown>;
  const issuer = fiscalSettings({ fiscal: raw.issuer });
  if (!issuer) return none;
  const { data: rel } = i.related_invoice_id
    ? await supabase
        .from("invoices")
        .select("invoice_type, point_of_sale, number")
        .eq("id", i.related_invoice_id)
        .maybeSingle()
    : { data: null };
  const type = i.invoice_type as InvoiceType;
  const number = voucherNumber(i.point_of_sale, Number(i.number));
  const related = rel
    ? `${INVOICE_LABEL[rel.invoice_type as InvoiceType]} ${voucherNumber(rel.point_of_sale, Number(rel.number))}`
    : null;
  const pdf = await invoicePdf(
    i,
    issuer,
    [
      type.startsWith("NC")
        ? "Anulación de servicios de alojamiento"
        : "Servicios de alojamiento y consumos de la estadía",
    ],
    related,
  );
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store",
      "Content-Disposition": attachment(`${type}-${number}.pdf`, true),
    },
  });
}
