"use server";
// Acciones de la pantalla Asistente: configuración del vendedor IA, políticas y base de
// conocimiento del alojamiento. Escriben con la sesión del usuario (RLS decide quién puede).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  BOT_MODES,
  BotSettingsSchema,
  LEVER_KINDS,
  REPLY_DELAY,
  ReplyDelaySchema,
} from "@/domain/sales/bot-settings";
import { normalizePhone } from "@/domain/identity/normalize";
import { getPanelContext } from "@/lib/auth";
import type { Json } from "@/lib/supabase/database.types";
import { POLICY_TOPICS } from "@/lib/labels";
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

const lines = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);

export async function saveBotSettingsAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const c = await current();
  if (!c) return { ok: false, message: "Elegí un alojamiento." };
  const phoneRaw = String(formData.get("manager_phone") ?? "").trim();
  const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
  if (phoneRaw && !phone)
    return {
      ok: false,
      message:
        "El teléfono del encargado no parece válido (ejemplo: 351 15 555 1234).",
    };
  const alias = String(formData.get("bank_alias") ?? "").trim();
  const holder = String(formData.get("bank_holder") ?? "").trim();
  if ((alias && !holder) || (!alias && holder))
    return {
      ok: false,
      message: "Para transferencia completá alias y titular.",
    };

  const delay = ReplyDelaySchema.safeParse({
    min: Number(formData.get("reply_delay_min")),
    max: Number(formData.get("reply_delay_max")),
  });
  if (!delay.success)
    return {
      ok: false,
      message: `La demora va de ${REPLY_DELAY.min} a ${REPLY_DELAY.max} segundos, y la de los mensajes largos no puede ser menor que la de los cortos.`,
    };

  const parsed = BotSettingsSchema.safeParse({
    reply_delay: delay.data,
    mode: z.enum(BOT_MODES).catch("shadow").parse(formData.get("mode")),
    assistant_name:
      String(formData.get("assistant_name") ?? "").trim() || undefined,
    manager_name:
      String(formData.get("manager_name") ?? "").trim() || undefined,
    manager_phone: phone,
    max_group: Number(formData.get("max_group") || 10),
    bank_transfer: alias
      ? {
          alias,
          holder,
          cbu: String(formData.get("bank_cbu") ?? "").trim() || null,
          bank: String(formData.get("bank_name") ?? "").trim() || null,
        }
      : null,
    sales_levers: LEVER_KINDS.flatMap((kind) =>
      lines(formData.get(`lever_${kind}`)).map((text) => ({ kind, text })),
    ),
    tone: {
      formal: formData.get("formal") === "on",
      emojis: formData.get("emojis") === "on",
      house_phrases: lines(formData.get("house_phrases")),
    },
  });
  if (!parsed.success)
    return {
      ok: false,
      message: "Revisá los datos: algún campo es demasiado largo o está vacío.",
    };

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
    .update({ settings: { ...settings, bot: parsed.data as unknown as Json } })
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
