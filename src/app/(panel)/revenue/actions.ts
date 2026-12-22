"use server";
// Acciones de Revenue y finanzas: costos, comisiones, topes, eventos y sugerencias de tarifa. Escriben
// con la sesión de la persona (RLS); la clave secreta se usa solo para recalcular sugerencias.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { OTA_CHANNELS } from "@/domain/channels/health-view";
import { COST_CATEGORIES } from "@/domain/revenue/costs";
import {
  decideSuggestion,
  refreshSuggestions,
} from "@/domain/revenue/suggestions";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { toLocalDateString } from "@/lib/dates";
import { openFinance } from "@/lib/finance";
import { parseMoneyToCents } from "@/lib/money";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });
const RETRY = "No se pudo guardar. Probá de nuevo.";
const COSTS = "/revenue/costos";
const RATES = "/revenue/tarifas";
const Month = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);
const Day = z.iso.date();
const MAX_CENTS = 100_000_000_000n;

function amountOf(raw: unknown): bigint | null {
  const cents = parseMoneyToCents(String(raw ?? "").trim());
  return cents === null || cents < 0n || cents > MAX_CENTS ? null : cents;
}

/** Carga o corrige un costo de un mes. Con el mismo nombre en el mismo mes, reemplaza el importe. */
export async function saveCostAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = z
    .object({
      month: Month,
      category: z.enum(
        Object.keys(COST_CATEGORIES) as [keyof typeof COST_CATEGORIES],
      ),
      name: z.string().trim().min(2).max(80),
      currency: z
        .enum(["ARS", "USD"])
        .catch(o.p.currency === "USD" ? "USD" : "ARS"),
    })
    .safeParse(Object.fromEntries(fd));
  if (!v.success)
    return no("Escribí un nombre para el costo y elegí de qué tipo es.");
  const cents = amountOf(fd.get("amount"));
  if (cents === null) return no("Revisá el importe. Ejemplo: 380.000");
  const row = {
    amount_cents: Number(cents),
    recurring: fd.get("recurring") === "on",
  };
  const { month, category, name, currency } = v.data;
  const { data: same, error } = await o.db
    .from("costs")
    .update(row)
    .eq("property_id", o.p.id)
    .eq("period_month", `${month}-01`)
    .eq("category", category)
    .eq("name", name)
    .eq("currency", currency)
    .select("id");
  if (error) return no(RETRY);
  if (!same.length) {
    const { error: failed } = await o.db.from("costs").insert({
      ...row,
      org_id: o.p.orgId,
      property_id: o.p.id,
      period_month: `${month}-01`,
      category,
      name,
      currency,
    });
    if (failed) return no(RETRY);
  }
  revalidatePath(COSTS);
  return {
    ok: true,
    message: same.length ? "Importe actualizado." : "Costo cargado.",
  };
}

/** Saca un costo del mes. Si viene repetido de un mes anterior, deja de repetirse. */
export async function removeCostAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return no(NO_MANAGE);
  const { data, error } =
    fd.get("repeated") === "1"
      ? await o.db
          .from("costs")
          .update({ recurring: false })
          .eq("id", id.data)
          .eq("property_id", o.p.id)
          .select("id")
      : await o.db
          .from("costs")
          .delete()
          .eq("id", id.data)
          .eq("property_id", o.p.id)
          .select("id");
  if (error || data.length !== 1) return no(RETRY);
  revalidatePath(COSTS);
  return { ok: true };
}

/** Comisión de cada portal según el contrato. Vale para las reservas hechas desde la fecha indicada. */
export async function saveCommissionsAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const since = String(fd.get("valid_from") ?? "").trim();
  const from = since ? Day.safeParse(since) : null;
  if (from && !from.success) return no("Revisá la fecha desde la que vale.");
  const rows: { channel: (typeof OTA_CHANNELS)[number] | null; pct: number }[] =
    [];
  for (const key of ["reference", ...OTA_CHANNELS] as const) {
    const raw = String(fd.get(`pct_${key}`) ?? "")
      .trim()
      .replace("%", "")
      .replace(",", ".");
    if (!raw) continue;
    const pct = Number(raw);
    if (!Number.isFinite(pct) || pct < 0 || pct > 60)
      return no("La comisión va de 0 a 60. Ejemplo: 15 o 17,5");
    rows.push({ channel: key === "reference" ? null : key, pct });
  }
  if (!rows.length) return no("Cargá al menos una comisión.");
  const { error } = await o.db.from("channel_commissions").upsert(
    rows.map((r) => ({
      ...r,
      org_id: o.p.orgId,
      property_id: o.p.id,
      ...(from ? { valid_from: from.data } : { valid_from: "2000-01-01" }),
    })),
    { onConflict: "property_id,channel,valid_from" },
  );
  if (error) return no(RETRY);
  // Las reservas nuevas que entren por el channel manager toman la comisión vigente de acá.
  if (!from || from.data <= toLocalDateString(new Date())) {
    const { data: p } = await o.db
      .from("properties")
      .select("settings")
      .eq("id", o.p.id)
      .single();
    const base =
      p?.settings &&
      typeof p.settings === "object" &&
      !Array.isArray(p.settings)
        ? p.settings
        : {};
    const old = base.ota_commission_pct;
    const pcts = {
      ...(old && typeof old === "object" && !Array.isArray(old) ? old : {}),
      ...Object.fromEntries(
        rows.flatMap((r) => (r.channel ? [[r.channel, r.pct]] : [])),
      ),
    };
    const { data, error: failed } = await o.db
      .from("properties")
      .update({
        settings: { ...base, ota_commission_pct: pcts } as NonNullable<Json>,
      })
      .eq("id", o.p.id)
      .select("id");
    if (failed || data.length !== 1) return no(RETRY);
  }
  revalidatePath(COSTS);
  return {
    ok: true,
    message: "Comisiones guardadas. Los números ya las usan.",
  };
}

/** Topes mensuales de IA y de WhatsApp. */
export async function saveBudgetsAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const rows: { kind: string; monthly_limit_cents: number }[] = [];
  for (const kind of ["ai", "whatsapp"]) {
    const raw = String(fd.get(kind) ?? "").trim();
    if (!raw) continue;
    const cents = amountOf(raw);
    if (!cents) return no("Revisá el tope. Ejemplo: 60.000");
    rows.push({ kind, monthly_limit_cents: Number(cents) });
  }
  if (!rows.length) return no("Escribí al menos un tope.");
  const { error } = await o.db.from("budgets").upsert(
    rows.map((r) => ({ ...r, org_id: o.p.orgId, property_id: o.p.id })),
    { onConflict: "org_id,property_id,kind" },
  );
  if (error)
    return no(
      error.code === "42501" ? "Los topes los cambia el dueño." : RETRY,
    );
  revalidatePath(COSTS);
  return { ok: true, message: "Topes guardados." };
}

export async function saveEventAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = z
    .object({
      name: z.string().trim().min(2).max(80),
      starts_on: Day,
      ends_on: Day,
    })
    .safeParse(Object.fromEntries(fd));
  if (!v.success) return no("Completá el nombre y las dos fechas.");
  if (v.data.ends_on < v.data.starts_on)
    return no("La última noche no puede ser anterior a la primera.");
  const { error } = await o.db
    .from("calendar_events")
    .insert({
      ...v.data,
      org_id: o.p.orgId,
      property_id: o.p.id,
      is_demo: o.p.isDemo,
    });
  if (error)
    return no(
      error.code === "23514" ? "Un evento dura hasta 60 noches." : RETRY,
    );
  await refreshSuggestions(createServiceClient(), o.p.id);
  revalidatePath(RATES);
  return {
    ok: true,
    message: "Evento guardado. Se volvieron a calcular las sugerencias.",
  };
}

export async function removeEventAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return no(NO_MANAGE);
  const { data, error } = await o.db
    .from("calendar_events")
    .delete()
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .select("id");
  if (error || data.length !== 1) return no(RETRY);
  await refreshSuggestions(createServiceClient(), o.p.id);
  revalidatePath(RATES);
  return { ok: true };
}

export async function refreshSuggestionsAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  try {
    const { proposed } = await refreshSuggestions(
      createServiceClient(),
      o.p.id,
    );
    revalidatePath(RATES);
    return {
      ok: true,
      message:
        proposed === 0
          ? "Hoy no hay fechas para subir."
          : proposed === 1
            ? "Hay 1 sugerencia."
            : `Hay ${proposed} sugerencias.`,
    };
  } catch {
    return no("No se pudo calcular. Probá de nuevo en un rato.");
  }
}

export async function decideSuggestionAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return no(NO_MANAGE);
  const service = createServiceClient();
  const approve = fd.get("decision") === "approve";
  const r = await decideSuggestion(
    o.db,
    service,
    { id: id.data, propertyId: o.p.id, userId: o.ctx.user.id, approve },
    { ariDb: service },
  );
  if (!r.ok) return no(r.message);
  revalidatePath(RATES);
  revalidatePath("/tarifas");
  return {
    ok: true,
    message: approve
      ? "Listo: la tarifa nueva ya está cargada."
      : "Descartada.",
  };
}
