"use server";
// Caja del turno, cierre diario a mano y datos fiscales del alojamiento.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { addCashMovement, closeCash, openCash } from "@/domain/pms/cash";
import { DESK_ERROR_TEXT } from "@/domain/pms/errors";
import { FiscalSettings, onlyDigits, validCuit } from "@/domain/pms/invoicing";
import { closeProperty } from "@/integrations/daily-close";
import { formatDate } from "@/lib/dates";
import { getDesk, NO_DESK, NO_MANAGE, type FormResult } from "@/lib/desk";
import { parseMoneyToCents } from "@/lib/money";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";
import { createServiceReader } from "@/lib/supabase/server";

const no = (message: string): FormResult => ({ ok: false, message });
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
function cents(fd: FormData, k: string): number | null {
  const c = parseMoneyToCents(str(fd, k));
  return c === null || c < 0n || c > 10_000_000_000_00n ? null : Number(c);
}

export async function openCashAction(fd: FormData): Promise<FormResult> {
  const desk = await getDesk(str(fd, "propertyId"));
  if (!desk) return no(NO_DESK);
  const opening = cents(fd, "opening");
  if (opening === null) return no(DESK_ERROR_TEXT.monto_invalido);
  const r = await openCash(
    createServiceClient(),
    desk.propertyId,
    opening,
    desk.userId,
  );
  if (!r.ok) return no(DESK_ERROR_TEXT[r.error]);
  revalidatePath("/caja");
  return { ok: true, message: "Caja abierta." };
}

/** La caja se busca por alojamiento: nadie puede mandar el id de la caja de otro hotel. */
async function openSession(propertyId: string) {
  const db = createServiceClient();
  const { data } = await (await createServiceReader())
    .from("cash_sessions")
    .select("id")
    .eq("property_id", propertyId)
    .is("closed_at", null)
    .maybeSingle();
  return { db, sessionId: data?.id ?? null };
}

export async function movementAction(fd: FormData): Promise<FormResult> {
  const desk = await getDesk(str(fd, "propertyId"));
  if (!desk) return no(NO_DESK);
  const kind = z
    .enum(["withdrawal", "deposit", "expense"])
    .safeParse(fd.get("kind")).data;
  const amountCents = cents(fd, "amount");
  if (!kind || !amountCents) return no(DESK_ERROR_TEXT.monto_invalido);
  const { db, sessionId } = await openSession(desk.propertyId);
  if (!sessionId) return no(DESK_ERROR_TEXT.caja_cerrada);
  const r = await addCashMovement(db, {
    sessionId,
    kind,
    amountCents,
    description: str(fd, "description").slice(0, 200),
    ref: z.uuid().safeParse(fd.get("ref")).data ?? crypto.randomUUID(),
    userId: desk.userId,
  });
  if (!r.ok) return no(DESK_ERROR_TEXT[r.error]);
  revalidatePath("/caja");
  return { ok: true, message: "Movimiento anotado." };
}

export async function closeCashAction(fd: FormData): Promise<FormResult> {
  const desk = await getDesk(str(fd, "propertyId"));
  if (!desk) return no(NO_DESK);
  const { db, sessionId } = await openSession(desk.propertyId);
  if (!sessionId || sessionId !== fd.get("sessionId"))
    return no(DESK_ERROR_TEXT.caja_cerrada);
  const counted: Record<string, number> = {};
  for (const k of fd.keys()) {
    const m =
      /^count-((?:ARS|USD):(?:cash|transfer|debit|credit|mercadopago|other))$/.exec(
        k,
      );
    if (!m) continue;
    // Puede dar negativo si en un medio hubo más devoluciones que cobros.
    const c = parseMoneyToCents(str(fd, k));
    if (c === null)
      return no(
        "Completá lo que contaste en cada medio. Si no hay nada, poné 0.",
      );
    counted[m[1]] = Number(c);
  }
  const r = await closeCash(db, {
    sessionId,
    counted,
    notes: str(fd, "notes").slice(0, 500),
    userId: desk.userId,
  });
  if (!r.ok)
    return no(
      r.error === "falta_motivo"
        ? "Lo contado no coincide con lo registrado. Revisalo o escribí el motivo de la diferencia."
        : DESK_ERROR_TEXT[r.error],
    );
  revalidatePath("/caja");
  return { ok: true, message: "Caja cerrada." };
}

export async function dailyCloseAction(fd: FormData): Promise<FormResult> {
  const desk = await getDesk(str(fd, "propertyId"));
  if (!desk) return no(NO_DESK);
  if (!desk.manager) return no(NO_MANAGE);
  const { outcome, date } = await closeProperty(
    createServiceClient(),
    desk.propertyId,
  );
  revalidatePath("/caja/cierres");
  if (!date) return no("El cierre de ayer se habilita a las 3:00.");
  if (outcome.status === "failed") {
    console.error("[cierre]", outcome.error);
    return no(
      "El cierre no se pudo completar. Probá de nuevo: no duplica nada.",
    );
  }
  const d = formatDate(`${date}T12:00:00Z`);
  return {
    ok: true,
    message:
      outcome.status === "skipped"
        ? `El cierre del ${d} ya estaba hecho.`
        : `Cierre del ${d} listo.`,
  };
}

export async function fiscalAction(fd: FormData): Promise<FormResult> {
  const desk = await getDesk(str(fd, "propertyId"));
  if (!desk) return no(NO_DESK);
  if (!desk.manager) return no(NO_MANAGE);
  if (!validCuit(str(fd, "cuit")))
    return no("El CUIT no es válido. Revisá los números.");
  const d = onlyDigits(str(fd, "cuit"));
  const fiscal = FiscalSettings.safeParse({
    razon_social: str(fd, "razon_social").slice(0, 120),
    cuit: `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`,
    iva: fd.get("iva"),
    punto_venta: Number(str(fd, "punto_venta")),
    ambiente:
      fd.get("ambiente") === "production" ? "production" : "homologation",
    domicilio: str(fd, "domicilio").slice(0, 200),
    iibb: str(fd, "iibb").slice(0, 40),
    inicio_actividades:
      z.iso.date().safeParse(str(fd, "inicio_actividades")).data ?? "",
  });
  if (!fiscal.success)
    return no("Revisá la razón social, la condición y el punto de venta.");
  const db = createServiceClient();

  const [cert, key] = [fd.get("cert"), fd.get("key")];
  const hasCert = cert instanceof File && cert.size > 0;
  const hasKey = key instanceof File && key.size > 0;
  if (hasCert !== hasKey)
    return no("Subí los dos archivos: el certificado y la clave privada.");
  if (hasCert && hasKey) {
    if (cert.size > 20_000 || key.size > 20_000)
      return no("Esos archivos no parecen un certificado de ARCA.");
    const pem = { cert: await cert.text(), key: await key.text() };
    if (
      !pem.cert.includes("BEGIN CERTIFICATE") ||
      !pem.key.includes("PRIVATE KEY")
    )
      return no(
        "Esos archivos no parecen un certificado de ARCA. Pedile al contador el .crt y el .key.",
      );
    const { data: secretId, error } = await db.rpc("store_secret", {
      p_secret: JSON.stringify(pem),
      p_name: `arca:${desk.propertyId}`,
      p_description: "Certificado de ARCA del alojamiento",
    });
    if (error || !secretId)
      return no("No se pudo guardar el certificado. Probá de nuevo.");
    const { error: e } = await db
      .from("integrations")
      .upsert(
        {
          org_id: desk.orgId,
          property_id: desk.propertyId,
          provider: "afipsdk",
          secret_id: secretId,
          status: "active",
        },
        { onConflict: "org_id,property_id,provider" },
      );
    if (e) return no("No se pudo guardar el certificado. Probá de nuevo.");
  }
  const base =
    desk.rawSettings && typeof desk.rawSettings === "object"
      ? desk.rawSettings
      : {};
  const { error } = await db
    .from("properties")
    .update({
      settings: {
        ...base,
        fiscal: fiscal.data,
      } as unknown as NonNullable<Json>,
    })
    .eq("id", desk.propertyId);
  if (error) return no(DESK_ERROR_TEXT.desconocido);
  await db
    .from("audit_log")
    .insert({
      org_id: desk.orgId,
      user_id: desk.userId,
      action: "fiscal_settings_saved",
      entity: "property",
      entity_id: desk.propertyId,
      diff: { ambiente: fiscal.data.ambiente, certificado: hasCert },
    });
  revalidatePath("/caja", "layout");
  return { ok: true, message: "Datos fiscales guardados." };
}
