"use server";
// Acciones de Contacto y viaje. Revisan que la persona sea dueña, encargada o Full House en ese
// alojamiento y escriben con su sesión (RLS).
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { parseMoneyToCents } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { draftReactivation, scanGaps } from "@/integrations/gap-fill";
import { ensureJourneys, runJourneys } from "@/integrations/journeys";
import { submitTemplates } from "@/integrations/whatsapp-templates";
import { launchCampaignAction, type DraftInput } from "../email/actions";

const no = (message: string): { ok: false; message: string } => ({
  ok: false,
  message,
});

async function openProperty(propertyId: unknown) {
  const id = z.uuid().safeParse(propertyId);
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === id.data);
  if (!p || !canManage(ctx, p.orgId, p.id)) return null;
  const db = await createClient();
  return { ctx, db, p };
}

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Rules = z
  .object({
    weekly_cap: z.coerce.number().int().min(0).max(7),
    monthly_cap: z.coerce.number().int().min(0).max(30),
    whatsapp_marketing_monthly_cap: z.coerce.number().int().min(0).max(4),
    send_from: HHMM,
    send_to: HHMM,
    ev_threshold_multiplier: z.coerce.number().min(1).max(200),
    pressure_threshold: z.coerce.number().min(1).max(50),
    occupancy_target: z.coerce.number().int().min(10).max(100),
    weekend_occupancy_target: z.coerce.number().int().min(10).max(100),
    gap_horizon_days: z.coerce.number().int().min(14).max(56),
  })
  .refine((r) => r.send_from < r.send_to, { path: ["send_to"] })
  .refine((r) => r.weekly_cap <= r.monthly_cap, { path: ["monthly_cap"] });

const MESSAGES: Record<string, string> = {
  send_to: "El horario tiene que terminar después de empezar.",
  monthly_cap: "El tope del mes no puede ser menor que el de la semana.",
  gap_horizon_days:
    "Las fechas flojas se miran entre 14 y 56 días hacia adelante.",
};

export async function saveRulesAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const parsed = Rules.safeParse(Object.fromEntries(fd));
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? "");
    return no(
      MESSAGES[field] ?? "Revisá los números: alguno quedó fuera de rango.",
    );
  }
  const marginText = String(fd.get("expected_margin") ?? "").trim();
  const margin = marginText ? parseMoneyToCents(marginText) : null;
  if (marginText && (margin === null || margin < 0n))
    return no("Revisá el valor de una reserva típica. Ejemplo: 250.000");
  const r = parsed.data;
  const { error } = await o.db.from("contact_policies").upsert(
    {
      org_id: o.p.orgId,
      property_id: o.p.id,
      weekly_cap: r.weekly_cap,
      monthly_cap: r.monthly_cap,
      whatsapp_marketing_monthly_cap: r.whatsapp_marketing_monthly_cap,
      send_from: r.send_from,
      send_to: r.send_to,
      ev_threshold_multiplier: r.ev_threshold_multiplier,
      pressure_threshold: r.pressure_threshold,
      occupancy_target: r.occupancy_target / 100,
      weekend_occupancy_target: r.weekend_occupancy_target / 100,
      gap_horizon_days: r.gap_horizon_days,
      expected_margin_cents: margin === null ? null : Number(margin),
      margin_currency: o.p.currency,
    },
    { onConflict: "property_id" },
  );
  if (error) return no("No se pudo guardar. Probá de nuevo.");
  revalidatePath("/contacto");
  revalidatePath("/contacto/reglas");
  return { ok: true, message: "Guardado." };
}

// ---------- Viajes ----------

const JourneyKeySchema = z.enum(["estadia", "cumpleanos", "aniversario"]);

export async function toggleJourneyAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const key = JourneyKeySchema.safeParse(fd.get("key"));
  if (!key.success) return no("Ese recorrido no existe.");
  const active = fd.get("active") === "true";
  await ensureJourneys(createServiceClient(), o.p.orgId, o.p.id);
  const { data, error } = await o.db
    .from("journeys")
    .update({ active })
    .eq("property_id", o.p.id)
    .eq("key", key.data)
    .select("id");
  if (error || !data.length) return no("No se pudo cambiar. Probá de nuevo.");
  revalidatePath("/contacto/viajes");
  return { ok: true, message: active ? "Prendido." : "Apagado." };
}

const Minutes = z.coerce.number().int().min(0).max(60);

export async function setAcceleratedAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const m = Minutes.safeParse(fd.get("minutes") ?? 0);
  if (!m.success) return no("Elegí cuántos minutos dura un día.");
  const minutes = m.data || null;
  const { error } = await o.db.from("contact_policies").upsert(
    {
      org_id: o.p.orgId,
      property_id: o.p.id,
      accelerated_minutes_per_day: minutes,
    },
    { onConflict: "property_id" },
  );
  if (error) return no("No se pudo guardar. Probá de nuevo.");
  revalidatePath("/contacto/viajes");
  return {
    ok: true,
    message: minutes
      ? `Modo acelerado prendido: cada día dura ${minutes === 1 ? "un minuto" : `${minutes} minutos`}. Vale para las reservas que entren desde ahora.`
      : "Modo acelerado apagado. Las reservas nuevas siguen el calendario real.",
  };
}

/**
 * Avanza los viajes del alojamiento. La llama la pantalla cada 20 segundos mientras el modo
 * acelerado está prendido, para verlo andar sin la tarea de fondo. Solo con el modo prendido.
 */
export async function tickJourneysAction(
  propertyId: string,
): Promise<{ ok: boolean; changed: number }> {
  const o = await openProperty(propertyId);
  if (!o) return { ok: false, changed: 0 };
  const { data: policy } = await o.db
    .from("contact_policies")
    .select("accelerated_minutes_per_day")
    .eq("property_id", o.p.id)
    .maybeSingle();
  if (!policy?.accelerated_minutes_per_day) return { ok: false, changed: 0 };
  const r = await runJourneys(createServiceClient(), {
    propertyId: o.p.id,
    limit: 30,
  });
  const changed =
    r.enrolled +
    (r.processed.done ?? 0) +
    (r.processed.waiting ?? 0) +
    (r.processed.cancelled ?? 0);
  return { ok: true, changed };
}

// ---------- Plantillas de WhatsApp ----------

export async function submitTemplatesAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const r = await submitTemplates(createServiceClient(), o.p.orgId, o.p.id);
  revalidatePath("/contacto/plantillas");
  if (r.problems.length && !r.submitted)
    return no(`${r.problems[0]!.name}: ${r.problems[0]!.problems[0]}`);
  if (!r.submitted)
    return { ok: true, message: "No había plantillas para mandar." };
  const n = r.submitted === 1 ? "1 plantilla" : `${r.submitted} plantillas`;
  return {
    ok: true,
    message: r.simulated
      ? `${n} quedaron como enviadas (simulado): Meta las va a revisar cuando esté conectada la app de WhatsApp.`
      : `${n} enviadas a Meta. La revisión suele tardar menos de un día.`,
  };
}

// ---------- Fechas flojas ----------

export async function scanGapsAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const r = await scanGaps(createServiceClient(), o.p.id);
  revalidatePath("/contacto/fechas-flojas");
  if (r.skipped === "no_units")
    return no("Cargá las unidades del alojamiento primero.");
  if (!r.gaps)
    return {
      ok: true,
      message: "Las próximas 2 a 8 semanas están por encima del objetivo.",
    };
  return {
    ok: true,
    message: r.proposals
      ? `Encontré ${r.proposals === 1 ? "una fecha floja nueva" : `${r.proposals} fechas flojas nuevas`}.`
      : "No hay fechas flojas nuevas: las que hay ya tienen su propuesta.",
  };
}

async function openProposal(fd: FormData) {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return null;
  const id = z.uuid().safeParse(fd.get("proposalId"));
  if (!id.success) return null;
  const { data } = await o.db
    .from("gap_fill_proposals")
    .select("id, status, campaign_id")
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .maybeSingle();
  return data && { ...o, proposal: data };
}

export async function approveGapAction(fd: FormData): Promise<FormResult> {
  const o = await openProposal(fd);
  if (!o) return no(NO_MANAGE);
  if (o.proposal.status !== "proposed")
    return no("Esta propuesta ya se decidió.");
  if (!o.proposal.campaign_id)
    return no("La campaña de esta propuesta ya no existe.");
  const { data: c } = await o.db
    .from("email_campaigns")
    .select("name, subject, preview_text, topic, segment_id, content, status")
    .eq("id", o.proposal.campaign_id)
    .maybeSingle();
  if (!c) return no("La campaña de esta propuesta ya no existe.");
  if (c.status !== "draft") return no("La campaña ya salió o está programada.");
  const content = c.content as { blocks?: unknown } | null;
  const r = await launchCampaignAction(
    o.p.id,
    o.proposal.campaign_id,
    {
      name: c.name,
      subject: c.subject ?? "",
      previewText: c.preview_text ?? "",
      topic: c.topic as "offers",
      segmentId: c.segment_id,
      blocks: (content?.blocks ?? []) as DraftInput["blocks"],
    },
    "",
  );
  if (!r.ok) return r;
  await createServiceClient()
    .from("gap_fill_proposals")
    .update({
      status: "approved",
      decided_by: o.ctx.user.id,
      decided_at: new Date().toISOString(),
    })
    .eq("id", o.proposal.id);
  revalidatePath("/contacto/fechas-flojas");
  return r;
}

export async function dismissGapAction(fd: FormData): Promise<FormResult> {
  const o = await openProposal(fd);
  if (!o) return no(NO_MANAGE);
  if (o.proposal.status !== "proposed")
    return no("Esta propuesta ya se decidió.");
  const service = createServiceClient();
  await service
    .from("gap_fill_proposals")
    .update({
      status: "dismissed",
      decided_by: o.ctx.user.id,
      decided_at: new Date().toISOString(),
    })
    .eq("id", o.proposal.id);
  if (o.proposal.campaign_id)
    await o.db
      .from("email_campaigns")
      .update({ status: "cancelled" })
      .eq("id", o.proposal.campaign_id)
      .eq("status", "draft");
  revalidatePath("/contacto/fechas-flojas");
  return { ok: true, message: "Descartada." };
}

const Months = z.coerce
  .number()
  .int()
  .refine((m) => [6, 12, 18, 24].includes(m));

export async function reactivationAction(fd: FormData): Promise<FormResult> {
  const o = await openProperty(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const m = Months.safeParse(fd.get("months"));
  if (!m.success) return no("Elegí hace cuánto no vienen.");
  const { campaignId } = await draftReactivation(
    createServiceClient(),
    o.p.id,
    m.data,
  );
  redirect(`/email/${campaignId}`);
}
