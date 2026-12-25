"use server";
// Acciones de la pantalla Asistente: configuración del vendedor IA, políticas y base de
// conocimiento del alojamiento. Escriben con la sesión del usuario (RLS decide quién puede).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { settingsFromForm } from "@/domain/sales/bot-settings-form";
import { getPanelContext } from "@/lib/auth";
import type { Json } from "@/lib/supabase/database.types";
import { PAYMENT_PRICE_METHODS, POLICY_TOPICS } from "@/lib/labels";
import { createClient } from "@/lib/supabase/server";

export type FormState = { ok: boolean; message: string | null };

async function current() {
  const ctx = await getPanelContext();
  if (!ctx.current) return null;
  return {
    property: ctx.current,
    userId: ctx.user.id,
    supabase: await createClient(),
  };
}

export async function saveBotSettingsAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const parsed = settingsFromForm(formData);
  if (!parsed.ok) return parsed;

  const { data: row } = await c.supabase
    .from("properties")
    .select("settings")
    .eq("id", c.property.id)
    .single();
  const settings = (
    row?.settings &&
    typeof row.settings === "object" &&
    !Array.isArray(row.settings)
      ? row.settings
      : {}
  ) as Record<string, Json>;
  const { data: updated, error } = await c.supabase
    .from("properties")
    .update({
      settings: { ...settings, bot: parsed.settings as unknown as Json },
    })
    .eq("id", c.property.id)
    .select("id");
  if (error || !updated?.length)
    return {
      ok: false,
      message: "No tenés permiso para cambiar la configuración.",
    };
  revalidatePath("/asistente");
  return { ok: true, message: "Guardado." };
}

/** Freno de mano: el vendedor deja de mandar solo y cada respuesta queda en borrador. */
export async function brakeBotAction(
  _prev: FormState,
  _formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const denied = {
    ok: false,
    message: "Esto lo puede hacer el dueño, el encargado o Full House.",
  };
  const { data: row } = await c.supabase
    .from("properties")
    .select("settings")
    .eq("id", c.property.id)
    .single();
  if (!row) return denied;
  const settings = (row.settings ?? {}) as Record<string, Json>;
  const bot = (settings.bot ?? {}) as Record<string, Json>;
  const { data: updated, error } = await c.supabase
    .from("properties")
    .update({ settings: { ...settings, bot: { ...bot, mode: "shadow" } } })
    .eq("id", c.property.id)
    .select("id");
  if (error || !updated.length) return denied;
  await c.supabase.from("audit_log").insert({
    org_id: c.property.orgId,
    user_id: c.userId,
    action: "bot_braked",
    entity: "property",
    entity_id: c.property.id,
    diff: { from: bot.mode ?? "shadow", to: "shadow" },
  });
  revalidatePath("/asistente");
  return { ok: true, message: "Listo: no manda nada sin tu aprobación." };
}

export async function savePoliciesAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const upserts = [];
  const removals: string[] = [];
  for (const topic of Object.keys(
    POLICY_TOPICS,
  ) as (keyof typeof POLICY_TOPICS)[]) {
    const text = String(formData.get(`policy_${topic}`) ?? "").trim();
    if (text.length > 1500)
      return {
        ok: false,
        message: "Cada política puede tener hasta 1500 caracteres.",
      };
    if (text)
      upserts.push({
        org_id: c.property.orgId,
        property_id: c.property.id,
        topic,
        text,
      });
    else removals.push(topic);
  }
  if (upserts.length) {
    const { error } = await c.supabase
      .from("policies")
      .upsert(upserts, { onConflict: "property_id,topic" });
    if (error)
      return {
        ok: false,
        message: "No tenés permiso para cambiar las políticas.",
      };
  }
  if (removals.length)
    await c.supabase
      .from("policies")
      .delete()
      .eq("property_id", c.property.id)
      .in("topic", removals);
  revalidatePath("/asistente");
  return { ok: true, message: "Guardado." };
}

/** Diferencia de precio por medio de pago, como política del hotel. Vacío: ese medio no cambia nada. */
export async function savePaymentPricesAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const upserts = [];
  const removals: string[] = [];
  for (const method of Object.keys(PAYMENT_PRICE_METHODS)) {
    const text = String(formData.get(`price_${method}`) ?? "").trim();
    if (!text) {
      removals.push(method);
      continue;
    }
    const pct = Number(text.replace(",", "."));
    if (!Number.isFinite(pct) || Math.abs(pct) > 50)
      return { ok: false, message: "Cada porcentaje va de -50 a 50." };
    upserts.push({
      org_id: c.property.orgId,
      property_id: c.property.id,
      method,
      adjustment_pct: pct,
    });
  }
  const denied = {
    ok: false,
    message: "No tenés permiso para cambiar los precios.",
  };
  if (upserts.length) {
    const { error } = await c.supabase
      .from("payment_price_rules")
      .upsert(upserts, { onConflict: "property_id,method" });
    if (error) return denied;
  }
  if (removals.length) {
    const { error } = await c.supabase
      .from("payment_price_rules")
      .delete()
      .eq("property_id", c.property.id)
      .in("method", removals);
    if (error) return denied;
  }
  revalidatePath("/asistente");
  return { ok: true, message: "Guardado." };
}

const Knowledge = z.object({
  id: z.uuid().optional(),
  topic: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1, "Falta el título").max(120),
  content: z.string().trim().min(1, "Falta el texto").max(2000),
});

export async function saveKnowledgeAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const parsed = Knowledge.safeParse({
    id: formData.get("id") || undefined,
    topic: formData.get("topic") || "general",
    title: formData.get("title"),
    content: formData.get("content"),
  });
  if (!parsed.success)
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Revisá los datos.",
    };
  const { id, ...fields } = parsed.data;
  const { data, error } = id
    ? await c.supabase
        .from("knowledge_items")
        .update(fields)
        .eq("id", id)
        .eq("property_id", c.property.id)
        .select("id")
    : await c.supabase
        .from("knowledge_items")
        .insert({
          ...fields,
          org_id: c.property.orgId,
          property_id: c.property.id,
        })
        .select("id");
  if (error || !data?.length)
    return {
      ok: false,
      message: "No tenés permiso para cambiar la información.",
    };
  revalidatePath("/asistente");
  return { ok: true, message: id ? "Guardado." : "Agregado." };
}

export async function deleteKnowledgeAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) return { ok: false, message: "No se encontró." };
  await c.supabase
    .from("knowledge_items")
    .delete()
    .eq("id", id.data)
    .eq("property_id", c.property.id);
  revalidatePath("/asistente");
  return { ok: true, message: null };
}
