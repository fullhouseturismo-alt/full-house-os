"use server";
// Acciones del mostrador. Cada una chequea el permiso con la sesión y escribe por el dominio.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { DESK_ERROR_TEXT, type DeskResult } from "@/domain/pms/errors";
import {
  addCharge,
  METHOD_KEYS,
  registerPayment,
  splitFolio,
} from "@/domain/pms/folio";
import { checkIn, checkOut } from "@/domain/pms/front-desk";
import {
  createCreditNote,
  createInvoice,
  issueDraft,
} from "@/domain/pms/invoice-issue";
import {
  CUSTOMER_CONDITIONS,
  fiscalSettings,
  type CustomerCondition,
  type DocType,
} from "@/domain/pms/invoicing";
import {
  FIELD_MODES,
  ReceptionSettings,
  REGISTRATION_FIELDS,
} from "@/domain/pms/reception-settings";
import { arcaFor } from "@/integrations/afipsdk";
import {
  deskForReservation,
  getDesk,
  NO_DESK,
  NO_MANAGE,
  type Desk,
  type FormResult,
} from "@/lib/desk";
import { parseMoneyToCents } from "@/lib/money";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { failRead } from "@/lib/supabase/strict-reads";

const no = (message: string): FormResult => ({ ok: false, message });
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const money = (fd: FormData, k: string): number | null => {
  const c = parseMoneyToCents(str(fd, k));
  return c === null || c > 10_000_000_000_00n || c < -10_000_000_000_00n
    ? null
    : Number(c);
};
const ref = (fd: FormData) =>
  z.uuid().safeParse(fd.get("ref")).data ?? crypto.randomUUID();

async function open(fd: FormData): Promise<{ desk: Desk; id: string } | null> {
  const id = str(fd, "reservationId");
  const desk = await deskForReservation(id);
  return desk ? { desk, id } : null;
}

function done<T>(id: string, r: DeskResult<T>, message: string): FormResult {
  if (!r.ok) return no(DESK_ERROR_TEXT[r.error]);
  refresh(id);
  return { ok: true, message };
}

function refresh(id: string) {
  revalidatePath("/recepcion");
  revalidatePath(`/recepcion/${id}`);
  revalidatePath(`/reservas/${id}`);
  revalidatePath("/caja");
}

export async function checkInAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const r = await checkIn(createServiceClient(), {
    reservationId: o.id,
    unitId: z.uuid().safeParse(fd.get("unitId")).data ?? null,
    keyInfo: str(fd, "keyInfo").slice(0, 120) || null,
    allowDirty: fd.get("allowDirty") === "on",
    today: o.desk.today,
    userId: o.desk.userId,
  });
  if (!r.ok) return no(r.message);
  refresh(o.id);
  revalidatePath("/calendario");
  return { ok: true, message: "Check-in hecho." };
}

export async function checkOutAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const reason = str(fd, "reason").slice(0, 300);
  if (reason && !o.desk.manager) return no(NO_MANAGE);
  const r = await checkOut(createServiceClient(), {
    reservationId: o.id,
    allowBalance: !!reason,
    reason: reason || null,
    userId: o.desk.userId,
  });
  if (!r.ok) return no(r.message);
  refresh(o.id);
  revalidatePath("/calendario");
  revalidatePath("/operaciones");
  return {
    ok: true,
    message: "Check-out hecho. La unidad ya figura para limpieza.",
  };
}

export async function chargeAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const kind = z
    .enum(["consumption", "extra", "adjustment"])
    .safeParse(fd.get("kind")).data;
  const price = money(fd, "price");
  const quantity =
    kind === "adjustment" ? 1 : Number(str(fd, "quantity") || "1");
  if (
    !kind ||
    price === null ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 999
  )
    return no(DESK_ERROR_TEXT.cargo_invalido);
  const sign =
    kind === "adjustment" && fd.get("direction") === "discount" ? -1 : 1;
  if (price <= 0) return no(DESK_ERROR_TEXT.monto_invalido);
  // Si no, un descuento por todo el saldo permitiría salir con deuda sin autorización.
  if (sign < 0 && !o.desk.manager) return no(NO_MANAGE);
  const r = await addCharge(createServiceClient(), {
    reservationId: o.id,
    kind,
    description:
      str(fd, "description").slice(0, 200) ||
      (kind === "adjustment" ? "Ajuste" : ""),
    quantity,
    unitPriceCents: sign * price,
    ref: ref(fd),
    folioId: z.uuid().safeParse(fd.get("folioId")).data ?? null,
    reason: str(fd, "reason").slice(0, 300) || null,
    date: o.desk.today,
    userId: o.desk.userId,
  });
  return done(
    o.id,
    r,
    kind === "adjustment" ? "Ajuste cargado." : "Cargado en la cuenta.",
  );
}

export async function paymentAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const method = z.enum(METHOD_KEYS).safeParse(fd.get("method")).data;
  const amount = money(fd, "amount");
  if (!method) return no(DESK_ERROR_TEXT.medio_invalido);
  if (!amount || amount < 0) return no(DESK_ERROR_TEXT.monto_invalido);
  const refund = fd.get("refund") === "1";
  const detail = str(fd, "detail").slice(0, 200);
  if (refund && !o.desk.manager) return no(NO_MANAGE);
  if (refund && !detail) return no(DESK_ERROR_TEXT.falta_motivo);
  const r = await registerPayment(createServiceClient(), {
    reservationId: o.id,
    method,
    amountCents: amount,
    ref: ref(fd),
    refund,
    folioId: z.uuid().safeParse(fd.get("folioId")).data ?? null,
    detail: detail || null,
    userId: o.desk.userId,
  });
  return done(o.id, r, refund ? "Devolución registrada." : "Cobro registrado.");
}

export async function splitAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const raw = str(fd, "amount");
  const amount = raw ? money(fd, "amount") : null;
  if (raw && (amount === null || amount <= 0))
    return no(DESK_ERROR_TEXT.monto_invalido);
  const r = await splitFolio(createServiceClient(), {
    reservationId: o.id,
    label: str(fd, "label").slice(0, 80),
    ref: ref(fd),
    itemIds: z.array(z.uuid()).max(200).safeParse(fd.getAll("item")).data ?? [],
    amountCents: amount,
    userId: o.desk.userId,
  });
  return done(o.id, r, "Cuenta dividida.");
}

const Customer = z.object({
  name: z.string().trim().max(120),
  condition: z.enum(
    Object.keys(CUSTOMER_CONDITIONS) as [
      CustomerCondition,
      ...CustomerCondition[],
    ],
  ),
  docType: z.coerce
    .number()
    .pipe(
      z.union([z.literal(80), z.literal(96), z.literal(94), z.literal(99)]),
    ),
  docNumber: z.string().trim().max(20),
});

export async function invoiceAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const fiscal = fiscalSettings(o.desk.rawSettings);
  if (!fiscal)
    return no(
      "Faltan los datos fiscales del alojamiento. Los carga el dueño o encargado en Caja, Facturas.",
    );
  const total = money(fd, "total");
  if (!total || total < 0) return no(DESK_ERROR_TEXT.monto_invalido);
  const c = Customer.safeParse(Object.fromEntries(fd));
  if (!c.success) return no("Revisá los datos de quien recibe la factura.");
  const db = createServiceClient();
  try {
    const r = await createInvoice(
      db,
      await arcaFor(db, o.desk.propertyId, fiscal),
      fiscal,
      {
        reservationId: o.id,
        requestId: ref(fd),
        totalCents: total,
        customer: { ...c.data, docType: c.data.docType as DocType },
        userId: o.desk.userId,
      },
    );
    refresh(o.id);
    revalidatePath("/caja/facturas");
    return r.ok ? { ok: true, message: "Factura emitida." } : no(r.message);
  } catch (err) {
    return no(err instanceof Error ? err.message : DESK_ERROR_TEXT.desconocido);
  }
}

/** Reintenta un comprobante que quedó pendiente, o anula uno con nota de crédito. */
export async function invoiceFollowupAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_DESK);
  const fiscal = fiscalSettings(o.desk.rawSettings);
  const invoiceId = z.uuid().safeParse(fd.get("invoiceId")).data;
  const credit = fd.get("mode") === "credit";
  if (!fiscal || !invoiceId) return no(DESK_ERROR_TEXT.desconocido);
  if (credit && !o.desk.manager) return no(NO_MANAGE);
  const db = createServiceClient();
  const { data: i } = await db
    .from("invoices")
    .select("id")
    .eq("id", invoiceId)
    .eq("reservation_id", o.id)
    .maybeSingle();
  if (!i) return no("No encontré ese comprobante.");
  try {
    const arca = await arcaFor(db, o.desk.propertyId, fiscal);
    const r = credit
      ? await createCreditNote(db, arca, {
          invoiceId,
          requestId: ref(fd),
          userId: o.desk.userId,
        })
      : await issueDraft(db, arca, invoiceId);
    refresh(o.id);
    revalidatePath("/caja/facturas");
    return r.ok
      ? {
          ok: true,
          message: credit ? "Nota de crédito emitida." : "Comprobante emitido.",
        }
      : no(r.message);
  } catch (err) {
    return no(err instanceof Error ? err.message : DESK_ERROR_TEXT.desconocido);
  }
}

/** Muestra los números de documento de una estadía. Queda registrado quién los vio. */
export async function revealDocumentsAction(
  ids: string[],
): Promise<Record<string, string>> {
  const parsed = z.array(z.uuid()).min(1).max(30).safeParse(ids);
  if (!parsed.success) return {};
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("read_guest_documents", {
    p_ids: parsed.data,
    p_purpose: "recepcion",
  });
  if (error) failRead("read_guest_documents", error);
  return Object.fromEntries(
    (data ?? []).map((d) => [d.registration_id, d.document_number]),
  );
}

export async function saveReceptionSettingsAction(
  fd: FormData,
): Promise<FormResult> {
  const desk = await getDesk(str(fd, "propertyId"));
  if (!desk) return no(NO_DESK);
  if (!desk.manager) return no(NO_MANAGE);
  const fields = Object.fromEntries(
    Object.keys(REGISTRATION_FIELDS).map((f) => [
      f,
      z
        .enum(FIELD_MODES)
        .catch("optional")
        .parse(fd.get(`field-${f}`)),
    ]),
  );
  const months = Number(str(fd, "retention_months"));
  if (!Number.isInteger(months) || months < 1 || months > 120)
    return no("La ficha se puede guardar entre 1 y 120 meses.");
  const reception = ReceptionSettings.parse({
    fields,
    retention_months: months,
    ask_photo: fd.get("ask_photo") === "on",
    auto_no_show: fd.get("auto_no_show") === "on",
    daily_close: fd.get("daily_close") === "on",
    check_in_time: str(fd, "check_in_time"),
    check_out_time: str(fd, "check_out_time"),
    house_rules: str(fd, "house_rules").slice(0, 4000),
  });
  const base =
    desk.rawSettings && typeof desk.rawSettings === "object"
      ? desk.rawSettings
      : {};
  const { error } = await createServiceClient()
    .from("properties")
    .update({
      settings: { ...base, reception } as unknown as NonNullable<Json>,
    })
    .eq("id", desk.propertyId);
  if (error) return no(DESK_ERROR_TEXT.desconocido);
  revalidatePath("/recepcion", "layout");
  return { ok: true, message: "Configuración guardada." };
}
