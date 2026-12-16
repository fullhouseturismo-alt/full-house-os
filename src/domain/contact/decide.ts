// Motor de contacto, versión provisoria (día 6): decide si un mensaje de marketing o de relación
// sale, por qué canal y cuándo. Lógica pura, sin base: recibe los hechos del huésped y devuelve
// la decisión. El día 14 se reemplaza por el motor completo (valor esperado con Beta, presión de
// contacto, silencios finos). Reglas de docs/MOTOR-CONTACTO.md que ya cumple:
// - baja (suppressions) o falta de consentimiento por canal: rechaza;
// - horario de 10:00 a 20:30 en la hora del huésped (o del hotel), domingos desde las 11: reprograma;
// - topes: 1 de marketing por semana, 3 por mes, WhatsApp de marketing 1 por mes;
// - escalera: conversación abierta, email, plantilla de marketing (solo con consentimiento);
// - alojado: ninguna venta;
// - lo que el huésped eligió en el pie de un email: temas que no quiere y como mucho uno por mes.
// Criterio: un mensaje dentro de la ventana de 24 h de una conversación que abrió el huésped es
// una respuesta en esa conversación (escalón 1 de la escalera): no cuesta plantilla y no suma a
// los topes de marketing. Sí respeta bajas, horario y silencios.
import { formatInTimeZone } from "date-fns-tz";
import { costMicros } from "@/integrations/whatsapp/pricing";
import { localToUtc, toLocalDateString } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];
export type ContactChannel = Enums["contact_channel"];
export type ContactPurpose = Enums["contact_purpose"];
export type ContactSource =
  | "campaign"
  | "journey"
  | "gap_fill"
  | "quote_followup"
  | "abandoned_booking"
  | "reactivation";

export type RejectReason =
  | "suppressed"
  | "no_consent"
  | "no_channel"
  | "weekly_cap"
  | "monthly_cap"
  | "whatsapp_monthly_cap"
  | "guest_staying"
  | "topic_muted"
  | "chosen_frequency"
  | "outside_window";

export const REJECT_REASON_TEXT: Record<RejectReason, string> = {
  suppressed: "Pidió la baja de ese canal",
  no_consent: "Sin consentimiento para ese canal",
  no_channel: "Ningún canal disponible",
  weekly_cap: "Ya recibió un mensaje de marketing esta semana",
  monthly_cap: "Ya recibió 3 mensajes de marketing este mes",
  whatsapp_monthly_cap: "Ya recibió un WhatsApp de marketing este mes",
  guest_staying: "Está alojado: solo mensajes de servicio",
  topic_muted: "Eligió no recibir emails de este tema",
  chosen_frequency: "Eligió recibir como mucho un email por mes",
  outside_window: "No hay horario permitido dentro de la ventana pedida",
};

export type ContactPolicy = {
  weeklyCap: number;
  monthlyCap: number;
  whatsappMarketingMonthlyCap: number;
  /** "HH:MM" en la hora del huésped. */
  sendFrom: string;
  sendTo: string;
  /** Domingos no antes de esta hora. */
  sundayFrom: string;
};

/** Valores iniciales de docs/MOTOR-CONTACTO.md (HIPÓTESIS, editables por hotel). */
export const DEFAULT_POLICY: ContactPolicy = {
  weeklyCap: 1,
  monthlyCap: 3,
  whatsappMarketingMonthlyCap: 1,
  sendFrom: "10:00",
  sendTo: "20:30",
  sundayFrom: "11:00",
};

/** Contactos de marketing ya enviados o programados (los que suman a los topes). */
export type RecentContacts = {
  marketingLast7d: number;
  marketingLast30d: number;
  whatsappMarketingLast30d: number;
};

export type GuestFacts = {
  /** Zona del huésped; si no se conoce, la del hotel. */
  timezone: string;
  hasEmail: boolean;
  /** Canales con baja: "email", "whatsapp" o "all". */
  suppressed: ReadonlySet<string>;
  consents: { marketingEmail: boolean; marketingWhatsapp: boolean };
  /** Alguna vez escribió por WhatsApp (requisito de la plantilla de marketing). */
  whatsappReplied: boolean;
  /** Vencimiento de la ventana de 24 h de su conversación de WhatsApp, si la hay. */
  serviceWindowExpiresAt: Date | null;
  staying: boolean;
  /** Lo que eligió en la página de preferencias de email. */
  emailMonthly?: boolean;
  mutedTopics?: ReadonlySet<string>;
  recent: RecentContacts;
};

export type DecisionInput = {
  purpose: ContactPurpose;
  /** Tema del email, si es una campaña. */
  topic?: string;
  allowedChannels: readonly ContactChannel[];
  window: { notBefore: Date; notAfter: Date };
  now: Date;
  policy: ContactPolicy;
  guest: GuestFacts;
};

export type Decision =
  | {
      decision: "scheduled";
      channel: ContactChannel;
      sendAt: Date;
      costMicros: number;
      /** Suma a los topes de marketing. */
      countsAsMarketing: boolean;
    }
  | { decision: "rejected"; reason: RejectReason };

/** Orden de la escalera: del más barato al más caro. */
export const CHANNEL_LADDER: readonly ContactChannel[] = [
  "whatsapp_session",
  "email",
  "whatsapp_invite",
  "retargeting",
  "whatsapp_template_marketing",
];

/** Margen para no mandar en el último minuto de la ventana de 24 h. */
const WINDOW_MARGIN_MS = 5 * 60_000;

function localMinutes(date: Date, tz: string): number {
  const [h, m] = formatInTimeZone(date, tz, "HH:mm").split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function startFor(date: Date, tz: string, policy: ContactPolicy): string {
  // ISO: 7 es domingo.
  const sunday = formatInTimeZone(date, tz, "i") === "7";
  return sunday && toMinutes(policy.sundayFrom) > toMinutes(policy.sendFrom)
    ? policy.sundayFrom
    : policy.sendFrom;
}

/** Primer instante permitido desde `from` según el horario (en la zona dada). */
export function nextAllowedTime(
  from: Date,
  tz: string,
  policy: ContactPolicy = DEFAULT_POLICY,
): Date {
  const minutes = localMinutes(from, tz);
  const start = startFor(from, tz, policy);
  if (minutes < toMinutes(start))
    return localToUtc(toLocalDateString(from, tz), start, tz);
  if (minutes <= toMinutes(policy.sendTo)) return from;
  // Pasó el horario: mañana a primera hora (mediodía local para no caer en un cambio de día raro).
  const today = toLocalDateString(from, tz);
  const noon = localToUtc(today, "12:00", tz);
  const tomorrow = toLocalDateString(
    new Date(noon.getTime() + 24 * 3_600_000),
    tz,
  );
  const tomorrowNoon = localToUtc(tomorrow, "12:00", tz);
  return localToUtc(tomorrow, startFor(tomorrowNoon, tz, policy), tz);
}

type ChannelCheck =
  | { ok: true; costMicros: number; countsAsMarketing: boolean }
  | { ok: false; why:
        | "suppressed"
        | "no_consent"
        | "unavailable"
        | "cap"
        | "topic"
        | "frequency";
    };

function isSuppressed(g: GuestFacts, channel: "email" | "whatsapp"): boolean {
  return g.suppressed.has(channel) || g.suppressed.has("all");
}

function checkChannel(
  channel: ContactChannel,
  input: DecisionInput,
  sendAt: Date,
): ChannelCheck {
  const g = input.guest;
  const marketing = input.purpose === "marketing";
  const needsConsent = input.purpose !== "service";
  switch (channel) {
    case "whatsapp_session": {
      if (needsConsent && isSuppressed(g, "whatsapp"))
        return { ok: false, why: "suppressed" };
      const open =
        g.serviceWindowExpiresAt !== null &&
        g.serviceWindowExpiresAt.getTime() - WINDOW_MARGIN_MS >
          sendAt.getTime();
      if (!open) return { ok: false, why: "unavailable" };
      // Respuesta dentro de la conversación abierta: entra en las 1.000 gratis del mes.
      return { ok: true, costMicros: 0, countsAsMarketing: false };
    }
    case "email": {
      if (!g.hasEmail) return { ok: false, why: "unavailable" };
      if (needsConsent && isSuppressed(g, "email"))
        return { ok: false, why: "suppressed" };
      if (marketing && !g.consents.marketingEmail)
        return { ok: false, why: "no_consent" };
      if (marketing && input.topic && g.mutedTopics?.has(input.topic))
        return { ok: false, why: "topic" };
      if (marketing && g.emailMonthly && g.recent.marketingLast30d >= 1)
        return { ok: false, why: "frequency" };
      return { ok: true, costMicros: 0, countsAsMarketing: marketing };
    }
    case "whatsapp_template_marketing": {
      if (isSuppressed(g, "whatsapp")) return { ok: false, why: "suppressed" };
      if (!g.consents.marketingWhatsapp)
        return { ok: false, why: "no_consent" };
      if (!g.whatsappReplied) return { ok: false, why: "unavailable" };
      if (
        g.recent.whatsappMarketingLast30d >=
        input.policy.whatsappMarketingMonthlyCap
      )
        return { ok: false, why: "cap" };
      return {
        ok: true,
        costMicros: costMicros("marketing", "AR", sendAt),
        countsAsMarketing: true,
      };
    }
    // Invitación a escribir y retargeting llegan con el motor completo (día 14).
    default:
      return { ok: false, why: "unavailable" };
  }
}

/** Decide canal y momento. Nunca manda: devuelve la decisión. */
export function decideContact(input: DecisionInput): Decision {
  const g = input.guest;
  if (g.staying && input.purpose !== "service" && input.purpose !== "recovery")
    return { decision: "rejected", reason: "guest_staying" };

  const from = new Date(
    Math.max(input.now.getTime(), input.window.notBefore.getTime()),
  );
  const sendAt = nextAllowedTime(from, g.timezone, input.policy);
  if (sendAt > input.window.notAfter)
    return { decision: "rejected", reason: "outside_window" };

  const marketing = input.purpose === "marketing";
  const overWeekly = g.recent.marketingLast7d >= input.policy.weeklyCap;
  const overMonthly = g.recent.marketingLast30d >= input.policy.monthlyCap;
  const blocked = new Set<string>();

  for (const channel of CHANNEL_LADDER) {
    if (!input.allowedChannels.includes(channel)) continue;
    const check = checkChannel(channel, input, sendAt);
    if (!check.ok) {
      blocked.add(check.why);
      continue;
    }
    if (marketing && check.countsAsMarketing && (overWeekly || overMonthly))
      return {
        decision: "rejected",
        reason: overWeekly ? "weekly_cap" : "monthly_cap",
      };
    return {
      decision: "scheduled",
      channel,
      sendAt,
      costMicros: check.costMicros,
      countsAsMarketing: check.countsAsMarketing,
    };
  }
  if (blocked.has("cap"))
    return { decision: "rejected", reason: "whatsapp_monthly_cap" };
  if (blocked.has("suppressed"))
    return { decision: "rejected", reason: "suppressed" };
  if (blocked.has("no_consent"))
    return { decision: "rejected", reason: "no_consent" };
  if (blocked.has("topic"))
    return { decision: "rejected", reason: "topic_muted" };
  if (blocked.has("frequency"))
    return { decision: "rejected", reason: "chosen_frequency" };
  return { decision: "rejected", reason: "no_channel" };
}

/** Cuenta los contactos que suman a los topes a partir de filas de contact_log. */
export function countRecent(
  rows: readonly {
    channel: ContactChannel | null;
    purpose: ContactPurpose;
    decision: string;
    send_at: string | null;
    created_at: string;
  }[],
  now: Date,
): RecentContacts {
  const week = now.getTime() - 7 * 86_400_000;
  const month = now.getTime() - 30 * 86_400_000;
  const out: RecentContacts = {
    marketingLast7d: 0,
    marketingLast30d: 0,
    whatsappMarketingLast30d: 0,
  };
  for (const r of rows) {
    if (r.purpose !== "marketing") continue;
    if (r.decision !== "scheduled" && r.decision !== "sent") continue;
    if (!r.channel || r.channel === "whatsapp_session") continue;
    const at = new Date(r.send_at ?? r.created_at).getTime();
    if (at >= month) out.marketingLast30d++;
    if (at >= week) out.marketingLast7d++;
    if (at >= month && r.channel === "whatsapp_template_marketing")
      out.whatsappMarketingLast30d++;
  }
  return out;
}

/** Política del hotel desde contact_policies (o los valores iniciales). */
export function policyFrom(
  row: {
    weekly_cap: number;
    monthly_cap: number;
    whatsapp_marketing_monthly_cap: number;
    send_from: string;
    send_to: string;
  } | null,
): ContactPolicy {
  if (!row) return DEFAULT_POLICY;
  return {
    ...DEFAULT_POLICY,
    weeklyCap: row.weekly_cap,
    monthlyCap: row.monthly_cap,
    whatsappMarketingMonthlyCap: row.whatsapp_marketing_monthly_cap,
    sendFrom: row.send_from.slice(0, 5),
    sendTo: row.send_to.slice(0, 5),
  };
}
