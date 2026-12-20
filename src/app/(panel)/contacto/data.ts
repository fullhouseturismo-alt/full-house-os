// Lecturas y textos de las pantallas de Contacto y viaje.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { ContactChannel, ContactSource } from "@/domain/contact";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const CONTACT_TABS = [
  { href: "/contacto", label: "Resumen" },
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
      "weekly_cap, monthly_cap, whatsapp_marketing_monthly_cap, send_from, send_to, ev_threshold_multiplier, pressure_threshold, occupancy_target, expected_margin_cents, accelerated_minutes_per_day",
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
    expected_margin_cents:
      data?.expected_margin_cents === null ||
      data?.expected_margin_cents === undefined
        ? null
        : Number(data.expected_margin_cents),
    accelerated_minutes_per_day: data?.accelerated_minutes_per_day ?? null,
  };
}
