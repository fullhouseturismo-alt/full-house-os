// Lecturas y textos de las pantallas de Contacto y viaje.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ContactChannel, ContactSource } from "@/domain/contact";
import { ensureJourneyTemplates } from "@/integrations/journeys";
import type { Database } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";

type Db = SupabaseClient<Database>;

export const CONTACT_TABS = [
  { href: "/contacto", label: "Resumen" },
  { href: "/contacto/viajes", label: "Viajes" },
  { href: "/contacto/fechas-flojas", label: "Fechas flojas" },
  { href: "/contacto/plantillas", label: "Plantillas" },
  { href: "/contacto/reglas", label: "Reglas" },
];

export const CHANNEL_LABEL: Record<ContactChannel, string> = {
  whatsapp_session: "WhatsApp en la charla",
  email: "Email",
  whatsapp_invite: "Invitación a escribir",
  retargeting: "Anuncio en Meta",
  whatsapp_template_marketing: "Plantilla de marketing",
  whatsapp_template_utility: "Plantilla de servicio",
};

export const SOURCE_LABEL: Record<ContactSource, string> = {
  campaign: "Campañas de email",
  journey: "Viaje del huésped",
  gap_fill: "Fechas flojas",
  quote_followup: "Seguimiento de cotizaciones",
  abandoned_booking: "Reserva web sin pagar",
  reactivation: "Reactivación",
};

/** Motivos que no son del motor (los pone quien manda al momento de enviar). */
export const SEND_REASON: Record<string, string> = {
  no_email: "No tenía email",
  no_conversation: "No tenía charla de WhatsApp",
  template_not_approved: "La plantilla no está aprobada por Meta",
  template_missing: "Faltaba la plantilla",
  not_staying: "No figuraba alojado",
  already_answered: "Ya había contestado",
  no_review_link: "Falta cargar el link de Google en Satisfacción",
  no_answer: "No contestó la encuesta",
  not_promoter: "No puso 9 o 10 en la encuesta",
  quote_not_delivered: "La cotización no le llegó",
  outbox_error: "No se pudo dejar en la bandeja de salida",
  journey_cancelled: "Se canceló el viaje (cambió o se canceló la reserva)",
};

const Panel = z.object({
  by_week: z
    .array(z.object({ week: z.string(), channel: z.string(), n: z.number() }))
    .catch([]),
  reasons: z
    .array(
      z.object({
        reason: z.string().nullable(),
        decision: z.string(),
        n: z.number(),
      }),
    )
    .catch([]),
  by_source: z
    .array(
      z.object({
        source: z.string(),
        sent: z.number(),
        scheduled: z.number(),
        rejected: z.number(),
      }),
    )
    .catch([]),
  whatsapp_cost_micros: z.coerce.number().catch(0),
  whatsapp_paid: z.number().catch(0),
  bookings: z
    .array(
      z.object({
        source: z.string(),
        channel: z.string().nullable(),
        n: z.number(),
        revenue_cents: z.coerce.number().nullable(),
      }),
    )
    .catch([]),
  unsubscribes: z
    .array(z.object({ channel: z.string(), n: z.number() }))
    .nullable()
    .catch([]),
  emails_sent: z.number().catch(0),
  pressure_threshold: z.coerce.number().catch(6),
  pressure: z
    .array(
      z.object({
        guest_id: z.string(),
        name: z.string().nullable(),
        pressure: z.coerce.number(),
        last: z.string().nullable(),
      }),
    )
    .catch([]),
  over_threshold: z.number().catch(0),
});
export type ContactPanel = z.infer<typeof Panel>;

export async function loadContactPanel(
  db: Db,
  propertyId: string,
  days: number,
): Promise<ContactPanel> {
  const from = new Date(Date.now() - days * 86_400_000);
  const { data } = await db.rpc("contact_panel", {
    p_property_id: propertyId,
    p_from: from.toISOString(),
  });
  return Panel.parse(data ?? {});
}

export type PolicyForm = {
  weekly_cap: number;
  monthly_cap: number;
  whatsapp_marketing_monthly_cap: number;
  send_from: string;
  send_to: string;
  ev_threshold_multiplier: number;
  pressure_threshold: number;
  occupancy_target: number;
  weekend_occupancy_target: number;
  gap_horizon_days: number;
  expected_margin_cents: number | null;
  accelerated_minutes_per_day: number | null;
};

export async function loadPolicy(
  db: Db,
  propertyId: string,
): Promise<PolicyForm & { exists: boolean }> {
  const { data } = await db
    .from("contact_policies")
    .select(
      "weekly_cap, monthly_cap, whatsapp_marketing_monthly_cap, send_from, send_to, ev_threshold_multiplier, pressure_threshold, occupancy_target, weekend_occupancy_target, gap_horizon_days, expected_margin_cents, accelerated_minutes_per_day",
    )
    .eq("property_id", propertyId)
    .maybeSingle();
  return {
    exists: Boolean(data),
    weekly_cap: data?.weekly_cap ?? 1,
    monthly_cap: data?.monthly_cap ?? 3,
    whatsapp_marketing_monthly_cap: data?.whatsapp_marketing_monthly_cap ?? 1,
    send_from: (data?.send_from ?? "10:00").slice(0, 5),
    send_to: (data?.send_to ?? "20:30").slice(0, 5),
    ev_threshold_multiplier: Number(data?.ev_threshold_multiplier ?? 20),
    pressure_threshold: Number(data?.pressure_threshold ?? 6),
    occupancy_target: Number(data?.occupancy_target ?? 0.7),
    weekend_occupancy_target: Number(data?.weekend_occupancy_target ?? 0.7),
    gap_horizon_days: data?.gap_horizon_days ?? 30,
    expected_margin_cents:
      data?.expected_margin_cents === null ||
      data?.expected_margin_cents === undefined
        ? null
        : Number(data.expected_margin_cents),
    accelerated_minutes_per_day: data?.accelerated_minutes_per_day ?? null,
  };
}

// ---------- Viajes ----------

export type StepLogView = {
  step: string;
  label: string;
  status: "sent" | "skipped";
  channel?: ContactChannel | null;
  reason?: string;
  at: string;
  simulated?: boolean;
};

export async function loadJourneys(db: Db, propertyId: string) {
  const [{ data: journeys }, { data: runs }, { data: policy }] =
    await Promise.all([
      db
        .from("journeys")
        .select("id, key, name, active")
        .eq("property_id", propertyId)
        .in("key", ["estadia", "cumpleanos", "aniversario"]),
      db
        .from("journey_runs")
        .select(
          "id, status, started_at, next_run_at, accelerated_minutes, cancel_reason, log, journeys(key), guests(display_name, first_name), reservations(check_in, check_out)",
        )
        .eq("property_id", propertyId)
        .order("started_at", { ascending: false })
        .limit(15),
      db
        .from("contact_policies")
        .select("accelerated_minutes_per_day")
        .eq("property_id", propertyId)
        .maybeSingle(),
    ]);
  return {
    journeys: journeys ?? [],
    runs: (runs ?? []).map((r) => ({
      ...r,
      log: (Array.isArray(r.log) ? r.log : []) as unknown as StepLogView[],
    })),
    minutesPerDay: policy?.accelerated_minutes_per_day ?? null,
  };
}

// ---------- Plantillas ----------

/** Las plantillas del alojamiento. La primera vez deja las del viaje como borrador (las escribe el servicio). */
export async function loadTemplates(db: Db, propertyId: string, orgId: string) {
  await ensureJourneyTemplates(createServiceClient(), orgId, propertyId);
  const { data } = await db
    .from("message_templates")
    .select(
      "id, name, language, category, body, variables, examples, status, meta_template_id, rejected_reason, submitted_at",
    )
    .eq("property_id", propertyId)
    .order("category", { ascending: false })
    .order("name");
  return (data ?? []).map((t) => ({
    ...t,
    variables: Array.isArray(t.variables) ? t.variables.map(String) : [],
    examples: Array.isArray(t.examples) ? t.examples.map(String) : [],
  }));
}

// ---------- Fechas flojas ----------

export async function loadProposals(db: Db, propertyId: string) {
  const { data } = await db
    .from("gap_fill_proposals")
    .select(
      "id, date_from, date_to, occupancy, target, weekday_occupancy, weekend_occupancy, weekend_target, free_nights, season, lever, status, decided_at, campaign_id, segments(name), email_campaigns(subject, status)",
    )
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false })
    .limit(20);
  return data ?? [];
}
