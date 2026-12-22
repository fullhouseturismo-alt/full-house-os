"use server";
// Acciones de Reglas de pauta: objetivos de costo, alta y edición, prender y apagar, y revisar ahora.
// Una regla nace siempre en modo prueba; pasarla a actuar lo hace solo la administración de Full House
// (la base lo impide a los demás).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  ACTIONS,
  Condition,
  METRICS,
  ruleProblem,
  ScaleParams,
  Scope,
  type Action,
} from "@/domain/ad-rules/rules";
import { evaluateAdRules } from "@/integrations/ad-rules";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { parseMoneyToCents } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });
const FAILED = "No se pudo guardar. Probá de nuevo.";
const PATH = "/pauta/reglas";
const MAX_CENTS = 100_000_000_000;

async function open(fd: FormData) {
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === fd.get("propertyId"));
  if (!p || !canManage(ctx, p.orgId, p.id)) return null;
  const db = await createClient();
  const { data } = await db.rpc("can_read", {
    target: p.orgId,
    area: "marketing",
  });
  return data === true ? { ctx, p, db } : null;
}

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
/** Centavos de un importe escrito a mano. null: vacío. undefined: no se entiende. */
function cents(raw: string): number | null | undefined {
  if (!raw) return null;
  const v = parseMoneyToCents(raw);
  const n = v === null ? NaN : Number(v);
  return n > 0 && n <= MAX_CENTS ? n : undefined;
}
const decimal = (raw: string) => Number(raw.replace(",", "."));

export async function saveTargetsAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const deposit = cents(text(fd, "deposit"));
  const qualified = cents(text(fd, "qualified"));
  if (deposit === undefined || qualified === undefined)
    return no("Revisá los importes. Ejemplo: 45.000");
  const { data: row } = await o.db
    .from("properties")
    .select("settings")
    .eq("id", o.p.id)
    .single();
  const base =
    row?.settings &&
    typeof row.settings === "object" &&
    !Array.isArray(row.settings)
      ? row.settings
      : {};
  const { data, error } = await o.db
    .from("properties")
    .update({
      settings: {
        ...base,
        ad_targets: { deposit_cents: deposit, qualified_cents: qualified },
      } as NonNullable<Json>,
    })
    .eq("id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  revalidatePath(PATH);
  return { ok: true, message: "Objetivos guardados." };
}

export async function saveRuleAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const name = text(fd, "name");
  if (name.length < 3 || name.length > 100)
    return no("Ponele un nombre a la regla.");
  const metric = z
    .enum(Object.keys(METRICS) as [keyof typeof METRICS])
    .safeParse(fd.get("metric")).data;
  const action = text(fd, "action") as Action;
  if (!metric || !Object.hasOwn(ACTIONS, action))
    return no("Elegí qué mirar y qué hacer.");
  const unit = fd.get("unit") === "x_target" ? "x_target" : "abs";
  const raw = text(fd, "value");
  const value =
    unit === "abs" && METRICS[metric].kind === "money"
      ? cents(raw)
      : decimal(raw);
  const condition = Condition.safeParse({
    metric,
    op: fd.get("op"),
    value,
    unit,
    days: Number(fd.get("days")),
    every_day: fd.get("every_day") === "on",
  });
  if (!condition.success)
    return no("Revisá el número contra el que se compara.");
  const campaign = text(fd, "campaign_id");
  const scope = Scope.safeParse({
    level: fd.get("level"),
    campaign_id: campaign || null,
  });
  if (!scope.success) return no("Elegí si mira cada anuncio o cada conjunto.");
  let params: ScaleParams | null = null;
  if (action === "scale_budget") {
    const p = ScaleParams.safeParse({
      pct: Number(text(fd, "pct") || NaN),
      max_daily_cents: cents(text(fd, "max_daily")),
    });
    if (!p.success)
      return no(
        "El cambio va entre -30 y 30 por ciento, y el techo por día es un importe.",
      );
    params = p.data;
  }
  const hours = z.coerce
    .number()
    .int()
    .min(24)
    .max(720)
    .safeParse(fd.get("cooldown"));
  if (!hours.success) return no("La espera va de 24 a 720 horas.");
  const problem = ruleProblem({
    scope: scope.data,
    condition: condition.data,
    action,
    params,
  });
  if (problem) return no(problem);
  if (scope.data.campaign_id) {
    const { data: c } = await o.db
      .from("ad_campaigns")
      .select("id, ad_accounts!inner(property_id)")
      .eq("external_id", scope.data.campaign_id)
      .eq("ad_accounts.property_id", o.p.id)
      .limit(1);
    if (!c?.length) return no("No encontré esa campaña.");
  }
  const row = {
    name,
    scope: scope.data as NonNullable<Json>,
    condition: condition.data as NonNullable<Json>,
    action,
    action_params: (params ?? {}) as NonNullable<Json>,
    cooldown_hours: hours.data,
    // Cambiar una regla la devuelve a modo prueba: lo aprobado era lo de antes.
    mode: "dry_run",
    live_at: null,
    live_by_email: null,
    last_run: null,
    last_run_at: null,
  };
  const id = z.uuid().safeParse(fd.get("id"));
  const { data, error } = id.success
    ? await o.db
        .from("automation_rules")
        .update(row)
        .eq("id", id.data)
        .eq("property_id", o.p.id)
        .select("id")
    : await o.db
        .from("automation_rules")
        .insert({
          ...row,
          org_id: o.p.orgId,
          property_id: o.p.id,
          active: true,
          created_by: o.ctx.user.id,
        })
        .select("id");
  if (error || !data.length)
    return no(
      id.success
        ? "No se pudo cambiar. Una regla que ya actúa la cambia solo Full House."
        : FAILED,
    );
  revalidatePath(PATH);
  return {
    ok: true,
    message:
      "Regla guardada en modo prueba: anota lo que haría, sin tocar nada.",
  };
}

async function change(
  fd: FormData,
  patch: {
    active?: boolean;
    mode?: "dry_run" | "live";
    live_at?: string | null;
    live_by_email?: string | null;
  },
  message: string,
): Promise<FormResult> {
  const o = await open(fd);
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return no(NO_MANAGE);
  if (patch.mode === "live" && !o.ctx.isAgencyAdmin)
    return no("Una regla empieza a actuar solo si la activa Full House.");
  const { data, error } = await o.db
    .from("automation_rules")
    .update(
      patch.mode === "live"
        ? { ...patch, live_by_email: o.ctx.user.email }
        : patch,
    )
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .select("id, name");
  if (error || !data.length)
    return no(
      "No se pudo cambiar. Una regla que ya actúa la maneja Full House.",
    );
  if (patch.mode) {
    const { error: noLog } = await o.db.from("audit_log").insert({
      org_id: o.p.orgId,
      user_id: o.ctx.user.id,
      action: patch.mode === "live" ? "ad_rule_live" : "ad_rule_dry_run",
      entity: "automation_rules",
      entity_id: id.data,
      diff: { name: data[0]!.name } as NonNullable<Json>,
    });
    if (noLog) console.error(`[reglas] sin registro: ${noLog.message}`);
  }
  revalidatePath(PATH);
  return { ok: true, message };
}

export async function toggleRuleAction(fd: FormData): Promise<FormResult> {
  const on = fd.get("to") === "on";
  return change(fd, { active: on }, on ? "Regla prendida." : "Regla apagada.");
}

export async function goLiveAction(fd: FormData): Promise<FormResult> {
  return change(
    fd,
    { mode: "live", live_at: new Date().toISOString() },
    "Listo: desde la próxima revisión, la regla actúa.",
  );
}

export async function backToTestAction(fd: FormData): Promise<FormResult> {
  return change(
    fd,
    { mode: "dry_run", live_at: null, live_by_email: null },
    "De vuelta en modo prueba.",
  );
}

export async function deleteRuleAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return no(NO_MANAGE);
  const { data, error } = await o.db
    .from("automation_rules")
    .delete()
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  revalidatePath(PATH);
  return { ok: true, message: "Regla borrada." };
}

export async function evaluateNowAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  if (!rateLimit(`reglas:${o.p.id}`, 20, 10 * 60_000))
    return no("Las revisaste varias veces seguidas. Esperá unos minutos.");
  const list = await evaluateAdRules(createServiceClient(), o.p.id);
  revalidatePath("/pauta", "layout");
  if (!list.length) return no("No hay reglas prendidas para revisar.");
  const hits = list.reduce((t, r) => t + r.matched, 0);
  const acted = list.reduce((t, r) => t + r.acted, 0);
  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;
  return {
    ok: true,
    message: `Se ${list.length === 1 ? "revisó" : "revisaron"} ${plural(list.length, "regla", "reglas")}: ${
      hits
        ? `${plural(hits, "caso cumple", "casos cumplen")} la condición.`
        : "nada cumple la condición."
    } ${acted ? `Se hicieron ${plural(acted, "cambio o aviso", "cambios o avisos")}.` : "No se tocó la cuenta."}`,
  };
}
