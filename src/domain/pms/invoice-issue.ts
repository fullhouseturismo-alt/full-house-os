// Emite una factura o nota de crédito. Primero guarda el borrador y el número, después le pide la
// autorización a ARCA. Si se corta en el medio, al reintentar pregunta si ese número ya salió, así
// nunca se emite dos veces.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { ArcaPort } from "@/integrations/afipsdk/types";
import { ArcaRejected } from "@/integrations/afipsdk/types";
import type { Database, Json } from "@/lib/supabase/database.types";
import { toLocalDateString } from "@/lib/dates";
import { DESK_ERROR_TEXT, deskError } from "./errors";
import {
  customerProblem, invoiceLetter, onlyDigits, splitVat,
  type Customer, type CustomerCondition, type FiscalSettings, type InvoiceType,
} from "./invoicing";

type Db = SupabaseClient<Database>;
export type IssueResult = { ok: true; invoiceId: string } | { ok: false; message: string; invoiceId?: string };

export async function createInvoice(
  db: Db,
  arca: ArcaPort,
  fiscal: FiscalSettings,
  input: { reservationId: string; requestId: string; totalCents: number; customer: Customer; userId: string },
): Promise<IssueResult> {
  const { data: r } = await db.from("reservations").select("currency").eq("id", input.reservationId).maybeSingle();
  if (!r) return { ok: false, message: DESK_ERROR_TEXT.reserva_inexistente };
  if (r.currency !== "ARS") return { ok: false, message: "Por ahora se factura solo en pesos. Esta reserva está en dólares: facturala por fuera." };
  const problem = customerProblem(input.customer, fiscal.iva, input.totalCents);
  if (problem) return { ok: false, message: problem };
  const letter = invoiceLetter(fiscal.iva, input.customer.condition);
  const vat = splitVat(input.totalCents, letter);
  const { data: id, error } = await db.rpc("draft_invoice", {
    p_reservation_id: input.reservationId,
    p_request_id: input.requestId,
    p_user: input.userId,
    p_data: {
      invoice_type: letter,
      point_of_sale: fiscal.punto_venta,
      customer_name: input.customer.docType === 99 && !input.customer.name ? "Consumidor final" : input.customer.name,
      customer_tax_id: input.customer.docType === 99 ? null : input.customer.docNumber.trim(),
      customer_tax_condition: input.customer.condition,
      customer_doc_type: input.customer.docType,
      net_cents: vat.netCents,
      vat_cents: vat.vatCents,
      total_cents: input.totalCents,
      environment: arca.environment,
      simulated: arca.simulated,
      raw: { issuer: fiscal } as unknown as Json,
    },
  });
  if (error || !id) return { ok: false, message: DESK_ERROR_TEXT[deskError(error)] };
  return issueDraft(db, arca, id);
}

export async function createCreditNote(
  db: Db,
  arca: ArcaPort,
  input: { invoiceId: string; requestId: string; userId: string },
): Promise<IssueResult> {
  const { data: i } = await db.from("invoices").select("*").eq("id", input.invoiceId).maybeSingle();
  if (!i?.reservation_id || i.invoice_type.startsWith("NC")) return { ok: false, message: DESK_ERROR_TEXT.nota_invalida };
  if (i.simulated !== arca.simulated || i.environment !== arca.environment)
    return { ok: false, message: "Esa factura se emitió en otro modo (simulado, prueba o real). No se puede anular desde acá." };
  const { data: id, error } = await db.rpc("draft_invoice", {
    p_reservation_id: i.reservation_id,
    p_request_id: input.requestId,
    p_user: input.userId,
    p_data: {
      invoice_type: `NC_${i.invoice_type}`,
      point_of_sale: i.point_of_sale,
      customer_name: i.customer_name,
      customer_tax_id: i.customer_tax_id,
      customer_tax_condition: i.customer_tax_condition,
      customer_doc_type: i.customer_doc_type,
      net_cents: i.net_cents,
      vat_cents: i.vat_cents,
      total_cents: i.total_cents,
      environment: i.environment,
      simulated: i.simulated,
      related_invoice_id: i.id,
      raw: i.raw,
    },
  });
  if (error || !id) return { ok: false, message: DESK_ERROR_TEXT[deskError(error)] };
  return issueDraft(db, arca, id);
}

export async function issueDraft(db: Db, arca: ArcaPort, invoiceId: string): Promise<IssueResult> {
  const { data: i } = await db.from("invoices").select("*, related:related_invoice_id(invoice_type, point_of_sale, number)").eq("id", invoiceId).single();
  if (!i) return { ok: false, message: DESK_ERROR_TEXT.desconocido };
  if (i.status === "issued") return { ok: true, invoiceId };
  if (i.status === "failed") return { ok: false, invoiceId, message: "ARCA rechazó ese comprobante. Hacé uno nuevo con los datos corregidos." };
  if (i.simulated !== arca.simulated || i.environment !== arca.environment)
    return { ok: false, invoiceId, message: "El modo de facturación cambió desde que se armó este comprobante." };
  const type = i.invoice_type as InvoiceType;
  const base = { type, pointOfSale: i.point_of_sale };
  const related = i.related as unknown as { invoice_type: InvoiceType; point_of_sale: number; number: number } | null;

  const finish = async (number: number, cae: string, due: string): Promise<IssueResult> => {
    const { error } = await db
      .from("invoices")
      .update({ status: "issued", number, cae, cae_due_date: due, issued_at: i.issued_at ?? new Date().toISOString(), error: null })
      .eq("id", i.id);
    if (error) return { ok: false, invoiceId, message: "ARCA autorizó el comprobante pero no se pudo guardar. Tocá Reintentar: no se emite dos veces." };
    await track(db, {
      orgId: i.org_id,
      propertyId: i.property_id,
      name: "invoice_issued",
      dedupKey: `invoice_issued:${i.id}`,
      source: "panel",
      valueCents: Number(i.total_cents),
      currency: "ARS",
      properties: { invoice_id: i.id, reservation_id: i.reservation_id, type, simulated: i.simulated },
    });
    return { ok: true, invoiceId };
  };
  const fail = async (message: string, rejected: boolean): Promise<IssueResult> => {
    await db.from("invoices").update({ error: message.slice(0, 500), ...(rejected ? { status: "failed", number: null } : {}) }).eq("id", i.id).eq("status", "draft");
    // Doble clic: si el otro pedido ya la emitió, está bien.
    const { data: again } = await db.from("invoices").select("status").eq("id", i.id).single();
    if (again?.status === "issued") return { ok: true, invoiceId };
    return {
      ok: false,
      invoiceId,
      message: rejected ? `ARCA rechazó el comprobante: ${message}` : "No hubo respuesta de ARCA. El comprobante quedó pendiente: tocá Reintentar en un rato.",
    };
  };

  try {
    if (i.number !== null) {
      const found = await arca.find({ ...base, number: Number(i.number) });
      if (found && found.totalCents === Number(i.total_cents)) return await finish(Number(i.number), found.cae, found.caeDueDate);
    }
    let number = 0;
    for (let attempt = 0; attempt < 4 && !number; attempt++) {
      const next = (await arca.lastNumber(i.point_of_sale, type)) + 1 + attempt;
      // Solo avanza quien logra guardar el número: dos personas a la vez no usan el mismo.
      const { error } = await db.from("invoices").update({ number: next, issued_at: new Date().toISOString() }).eq("id", i.id).eq("status", "draft");
      if (!error) number = next;
    }
    if (!number) return await fail("Numeración ocupada", false);
    const r = await arca.authorize({
      ...base,
      number,
      date: toLocalDateString(new Date()),
      serviceFrom: i.service_from ?? toLocalDateString(new Date()),
      serviceTo: i.service_to ?? toLocalDateString(new Date()),
      docType: i.customer_doc_type ?? 99,
      docNumber: onlyDigits(i.customer_tax_id ?? ""),
      customer: (i.customer_tax_condition ?? "consumidor_final") as CustomerCondition,
      netCents: Number(i.net_cents),
      vatCents: Number(i.vat_cents),
      totalCents: Number(i.total_cents),
      related: related ? { type: related.invoice_type, pointOfSale: related.point_of_sale, number: Number(related.number) } : null,
    });
    return await finish(number, r.cae, r.caeDueDate);
  } catch (err) {
    console.error("[factura]", err instanceof Error ? err.message : err);
    return fail(err instanceof Error ? err.message : "Error desconocido", err instanceof ArcaRejected);
  }
}
