// Motor de contacto (día 14): decide si un mensaje de marketing, relación, servicio o recuperación
// sale, por qué canal y cuándo. Lógica pura, sin base: recibe los hechos del huésped y devuelve la
// decisión. Reglas de docs/MOTOR-CONTACTO.md:
// - escalera del más barato al más caro: conversación abierta, email, invitación a escribir
//   (email con botón de WhatsApp), retargeting en Meta y, al final, plantilla de marketing paga
//   solo con consentimiento, si ya respondió por WhatsApp y si el valor esperado supera el umbral;
// - servicio: conversación abierta, email y plantilla utility solo si no hay otra; no suma a topes;
// - topes (1 por semana, 3 por mes, WhatsApp 1 por mes) y horario de 10 a 20.30 en su hora;
// - silencios: alojado, reserva futura (solo su estadía y una oferta antes de llegar), queja o pulso
//   bajo (solo recuperación), dos WhatsApp ignorados (pausa 90 días), emails sin abrir (6: mensual,
//   12: se deja), presión de contacto y bajas;
// - dos pedidos que compiten el mismo día: gana el de mayor valor esperado; el otro se corre de día
//   dentro de su ventana o se descarta con motivo.
// Criterio: un mensaje dentro de la ventana de 24 h de una conversación que abrió el huésped es una
// respuesta en esa conversación: no cuesta plantilla y no suma a los topes de marketing.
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
  | "outside_window"
  | "future_stay"
  | "recovery_only"
  | "whatsapp_paused"
  | "emails_unopened"
  | "pressure"
  | "same_day"
  | "low_value"
  | "replaced";

export const REJECT_REASON_TEXT: Record<RejectReason, string> = {
  suppressed: "Pidió la baja de ese canal",
  no_consent: "Sin consentimiento para ese canal",
  no_channel: "Ningún canal disponible",
  weekly_cap: "Ya recibió un mensaje de marketing esta semana",
  monthly_cap: "Ya recibió 3 mensajes de marketing este mes",
  whatsapp_monthly_cap: "Ya recibió un WhatsApp de marketing este mes",
  guest_staying: "Está alojado: solo mensajes de servicio",
  topic_muted: "Eligió no recibir emails de este tema",
  chosen_frequency: "Recibe como mucho un email por mes",
  outside_window: "No hay horario permitido dentro de la ventana pedida",
  future_stay:
    "Tiene una reserva por delante: solo datos de su estadía y una oferta antes de llegar",
  recovery_only:
    "Tuvo una queja o un pulso bajo en los últimos 60 días: solo recuperación",
  whatsapp_paused: "Ignoró dos WhatsApp seguidos: WhatsApp en pausa 90 días",
  emails_unopened: "No abrió los últimos 12 emails: se dejó de enviar",
  pressure: "Recibió mucho en los últimos días: el motor espera",
  same_day: "Ese día ya tiene otro mensaje con más valor",
  low_value: "El valor esperado no justifica pagar la plantilla",
  replaced: "Lo reemplazó un mensaje de más valor para el mismo día",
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
  /** La plantilla paga sale solo si el valor esperado supera este múltiplo de su costo. */
  evThresholdMultiplier: number;
  /** Por encima de este puntaje de presión el motor espera. */
  pressureThreshold: number;
  /** Costo estimado del retargeting por persona y pedido, en micro dólares. */
  retargetingCostMicros: number;
};

/** Valores iniciales de docs/MOTOR-CONTACTO.md (HIPÓTESIS, editables por hotel). */
export const DEFAULT_POLICY: ContactPolicy = {
  weeklyCap: 1,
  monthlyCap: 3,
  whatsappMarketingMonthlyCap: 1,
  sendFrom: "10:00",
  sendTo: "20:30",
  sundayFrom: "11:00",
  evThresholdMultiplier: 20,
  pressureThreshold: 6,
  retargetingCostMicros: 50_000,
};

/** Contactos de marketing ya enviados o programados (los que suman a los topes). */
export type RecentContacts = {
  marketingLast7d: number;
  marketingLast30d: number;
  whatsappMarketingLast30d: number;
};

/** Un mensaje de marketing que ya ocupa lugar: enviado o programado. */
export type MarketingSlot = {
  id: string;
  sendAt: Date;
  expectedValueCents: number | null;
  /** Programado y todavía sin salir: se puede reemplazar. */
  pending: boolean;
};

export type GuestFacts = {
  /** Zona del huésped; si no se conoce, la del hotel. */
  timezone: string;
  hasEmail: boolean;
  hasPhone?: boolean;
  /** Canales con baja: "email", "whatsapp" o "all". */
  suppressed: ReadonlySet<string>;
  consents: {
    marketingEmail: boolean;
    marketingWhatsapp: boolean;
    retargeting?: boolean;
  };
  /** Alguna vez escribió por WhatsApp (requisito de la plantilla de marketing). */
  whatsappReplied: boolean;
  /** Vencimiento de la ventana de 24 h de su conversación de WhatsApp, si la hay. */
  serviceWindowExpiresAt: Date | null;
  staying: boolean;
  /** Reserva confirmada por delante y cuántas ofertas antes de llegar ya recibió. */
  upcomingStay?: { preArrivalOffers: number } | null;
  /** Queja o pulso de 3 o menos en los últimos 60 días. */
  recentComplaint?: boolean;
  /** Ignoró dos WhatsApp de marketing seguidos: pausa hasta esta fecha. */
  whatsappPausedUntil?: Date | null;
  /** Emails seguidos sin abrir (los últimos). */
  unopenedEmailsInARow?: number;
  /** Puntaje de presión de contacto (ver pressure.ts). */
  pressure?: number;
  /** El hotel tiene número de WhatsApp para la invitación a escribir. */
  hotelWhatsapp?: boolean;
  /** Lo que eligió en la página de preferencias de email. */
  emailMonthly?: boolean;
  mutedTopics?: ReadonlySet<string>;
  recent: RecentContacts;
  /** Mensajes de marketing ya enviados o programados (últimos 31 días y futuros). */
  marketingSlots?: readonly MarketingSlot[];
};

/** Datos para el valor esperado: probabilidad por canal, margen y conversión del costo. */
export type ValueInput = {
  marginCents: number;
  /** Centavos de la moneda del hotel por dólar. */
  centsPerUsd: number;
  probability: (channel: ContactChannel) => number;
};

export type DecisionInput = {
  purpose: ContactPurpose;
  /** Tema del pedido. "pre_arrival" marca la única oferta antes de llegar. */
  topic?: string;
  /** De dónde sale el pedido. Lo que el huésped mismo empezó no se silencia por tener otra reserva. */
  source?: ContactSource;
  allowedChannels: readonly ContactChannel[];
  window: { notBefore: Date; notAfter: Date };
  now: Date;
  policy: ContactPolicy;
  guest: GuestFacts;
  value?: ValueInput;
  /** Modo acelerado de prueba (días como minutos): no espera el horario permitido. */
  ignoreHours?: boolean;
};

export type Decision =
  | {
      decision: "scheduled";
      channel: ContactChannel;
      sendAt: Date;
      costMicros: number;
      /** Suma a los topes de marketing. */
      countsAsMarketing: boolean;
      expectedValueCents: number | null;
      /** Mensaje programado de menos valor que este reemplaza. */
      replaces?: string;
    }
  | { decision: "rejected"; reason: RejectReason };

/** Orden de la escalera de marketing y relación: del más barato al más caro. */
export const CHANNEL_LADDER: readonly ContactChannel[] = [
  "whatsapp_session",
  "email",
  "whatsapp_invite",
  "retargeting",
  "whatsapp_template_marketing",
];

/** Escalera de servicio: la plantilla utility se cobra siempre, va al final. */
export const SERVICE_LADDER: readonly ContactChannel[] = [
  "whatsapp_session",
  "email",
  "whatsapp_template_utility",
];

/** Margen para no mandar en el último minuto de la ventana de 24 h. */
const WINDOW_MARGIN_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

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

/** Primera hora permitida del día siguiente (en la zona dada). */
function nextDayStart(from: Date, tz: string, policy: ContactPolicy): Date {
  const today = toLocalDateString(from, tz);
  // Mediodía local para no caer en un cambio de día raro.
  const noon = localToUtc(today, "12:00", tz);
  const tomorrow = toLocalDateString(new Date(noon.getTime() + DAY_MS), tz);
  const tomorrowNoon = localToUtc(tomorrow, "12:00", tz);
  return localToUtc(tomorrow, startFor(tomorrowNoon, tz, policy), tz);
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
  return nextDayStart(from, tz, policy);
}

type Why =
  | "suppressed"
  | "no_consent"
  | "unavailable"
  | "cap"
  | "topic"
  | "frequency"
  | "unopened"
  | "paused"
  | "low_value";

type ChannelCheck =
  | { ok: true; costMicros: number; countsAsMarketing: boolean }
  | { ok: false; why: Why };

function isSuppressed(g: GuestFacts, channel: "email" | "whatsapp"): boolean {
  return g.suppressed.has(channel) || g.suppressed.has("all");
}

/** Mismo criterio para el email y la invitación a escribir (que viaja en un email). */
function checkEmail(input: DecisionInput): ChannelCheck {
  const g = input.guest;
  const marketing = input.purpose === "marketing";
  if (!g.hasEmail) return { ok: false, why: "unavailable" };
  if (input.purpose !== "service" && isSuppressed(g, "email"))
    return { ok: false, why: "suppressed" };
  if (!marketing) return { ok: true, costMicros: 0, countsAsMarketing: false };
  if (!g.consents.marketingEmail) return { ok: false, why: "no_consent" };
  if (input.topic && g.mutedTopics?.has(input.topic))
    return { ok: false, why: "topic" };
  const unopened = g.unopenedEmailsInARow ?? 0;
  if (unopened >= 12) return { ok: false, why: "unopened" };
  // Eligió uno por mes, o no abrió los últimos 6: como mucho uno por mes.
  if ((g.emailMonthly || unopened >= 6) && g.recent.marketingLast30d >= 1)
    return { ok: false, why: "frequency" };
  return { ok: true, costMicros: 0, countsAsMarketing: true };
}

function evFor(
  input: DecisionInput,
  channel: ContactChannel,
  cost: number,
): number | null {
  const v = input.value;
  if (!v) return null;
  const costInCents = Math.round((cost / 1_000_000) * v.centsPerUsd);
  return Math.round(v.probability(channel) * v.marginCents - costInCents);
}

function checkChannel(
  channel: ContactChannel,
  input: DecisionInput,
  sendAt: Date,
): ChannelCheck {
  const g = input.guest;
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
    case "email":
      return checkEmail(input);
    case "whatsapp_invite": {
      // Email con botón de WhatsApp y texto precargado: el huésped abre la charla.
      if (!g.hotelWhatsapp) return { ok: false, why: "unavailable" };
      if (isSuppressed(g, "whatsapp")) return { ok: false, why: "suppressed" };
      return checkEmail(input);
    }
    case "retargeting": {
      if (input.purpose === "service") return { ok: false, why: "unavailable" };
      if (g.suppressed.has("all")) return { ok: false, why: "suppressed" };
      if (!g.consents.retargeting) return { ok: false, why: "no_consent" };
      if (!g.hasEmail && !g.hasPhone) return { ok: false, why: "unavailable" };
      // Un anuncio no es un mensaje: no suma a los topes, sí a la presión (pesa poco).
      return {
        ok: true,
        costMicros: input.policy.retargetingCostMicros,
        countsAsMarketing: false,
      };
    }
    case "whatsapp_template_marketing": {
      if (isSuppressed(g, "whatsapp")) return { ok: false, why: "suppressed" };
      if (!g.consents.marketingWhatsapp)
        return { ok: false, why: "no_consent" };
      if (!g.whatsappReplied) return { ok: false, why: "unavailable" };
      if (g.whatsappPausedUntil && g.whatsappPausedUntil > sendAt)
        return { ok: false, why: "paused" };
      if (
        g.recent.whatsappMarketingLast30d >=
        input.policy.whatsappMarketingMonthlyCap
      )
        return { ok: false, why: "cap" };
      const cost = costMicros("marketing", "AR", sendAt);
      const ev = evFor(input, channel, cost);
      // Sin valor esperado calculado no se paga nunca.
      if (
        ev === null ||
        ev <= input.policy.evThresholdMultiplier * costInCentsOf(input, cost)
      )
        return { ok: false, why: "low_value" };
      return { ok: true, costMicros: cost, countsAsMarketing: true };
    }
    case "whatsapp_template_utility": {
      // Solo para servicio: se cobra siempre, aun dentro de la ventana.
      if (input.purpose !== "service") return { ok: false, why: "unavailable" };
      if (!g.hasPhone) return { ok: false, why: "unavailable" };
      return {
        ok: true,
        costMicros: costMicros("utility", "AR", sendAt),
        countsAsMarketing: false,
      };
    }
  }
}

function costInCentsOf(input: DecisionInput, cost: number): number {
  const perUsd = input.value?.centsPerUsd ?? 100;
  return Math.round((cost / 1_000_000) * perUsd);
}

/** Silencios que frenan el pedido entero, antes de mirar canales. */
function silenceFor(input: DecisionInput): RejectReason | null {
  const g = input.guest;
  const p = input.purpose;
  if (p === "service") return null;
  if (g.staying && p !== "recovery") return "guest_staying";
  if (g.recentComplaint && p !== "recovery") return "recovery_only";
  const ownAction =
    input.source === "abandoned_booking" || input.source === "quote_followup";
  if (g.upcomingStay && p !== "recovery" && !ownAction) {
    // Con reserva por delante: una sola oferta antes de llegar, nada más de venta.
    const preArrival =
      input.topic === "pre_arrival" && g.upcomingStay.preArrivalOffers < 1;
    if (!preArrival) return "future_stay";
  }
  if (p === "marketing" && (g.pressure ?? 0) >= input.policy.pressureThreshold)
    return "pressure";
  return null;
}

function sameLocalDay(a: Date, b: Date, tz: string): boolean {
  return toLocalDateString(a, tz) === toLocalDateString(b, tz);
}

type SlotOutcome =
  | { ok: true; sendAt: Date; replaces?: string }
  | { ok: false; reason: RejectReason };

/**
 * Lugar para un mensaje que suma a los topes. Si el tope o el mismo día lo frenan, puede
 * reemplazar a uno programado (sin salir) de menos valor; si solo choca el día, se corre de día
 * dentro de la ventana.
 */
function findSlot(
  input: DecisionInput,
  sendAt: Date,
  ev: number | null,
): SlotOutcome {
  const g = input.guest;
  const tz = g.timezone;
  const slots = g.marketingSlots ?? [];
  const overWeekly = g.recent.marketingLast7d >= input.policy.weeklyCap;
  const overMonthly = g.recent.marketingLast30d >= input.policy.monthlyCap;
  const sameDay = slots.filter((s) => sameLocalDay(s.sendAt, sendAt, tz));

  if (!overWeekly && !overMonthly && sameDay.length === 0)
    return { ok: true, sendAt };

  // ¿Hay uno programado de menos valor cuyo lugar libera todo lo que frena?
  const replaceable = slots
    .filter(
      (s) =>
        s.pending &&
        ev !== null &&
        (s.expectedValueCents ?? 0) < ev &&
        (sameDay.length === 0 ||
          (sameDay.length === 1 && sameDay[0]!.id === s.id)),
    )
    .sort((a, b) => (a.expectedValueCents ?? 0) - (b.expectedValueCents ?? 0));
  const weekAgo = input.now.getTime() - 7 * DAY_MS;
  for (const s of replaceable) {
    const inWeek = s.sendAt.getTime() >= weekAgo ? 1 : 0;
    const weekOk = g.recent.marketingLast7d - inWeek < input.policy.weeklyCap;
    const monthOk = g.recent.marketingLast30d - 1 < input.policy.monthlyCap;
    if (weekOk && monthOk) return { ok: true, sendAt, replaces: s.id };
  }

  if (overWeekly) return { ok: false, reason: "weekly_cap" };
  if (overMonthly) return { ok: false, reason: "monthly_cap" };

  // Solo choca el día: se corre al primer día libre dentro de la ventana.
  let next = sendAt;
  for (let i = 0; i < 31; i++) {
    next = nextDayStart(next, tz, input.policy);
    if (next > input.window.notAfter) break;
    if (!slots.some((s) => sameLocalDay(s.sendAt, next, tz)))
      return { ok: true, sendAt: next };
  }
  return { ok: false, reason: "same_day" };
}

const WHY_ORDER: [Why, RejectReason][] = [
  ["cap", "whatsapp_monthly_cap"],
  ["suppressed", "suppressed"],
  ["no_consent", "no_consent"],
  ["topic", "topic_muted"],
  ["unopened", "emails_unopened"],
  ["frequency", "chosen_frequency"],
  ["paused", "whatsapp_paused"],
  ["low_value", "low_value"],
];

/** Decide canal y momento. Nunca manda: devuelve la decisión. */
export function decideContact(input: DecisionInput): Decision {
  const silence = silenceFor(input);
  if (silence) return { decision: "rejected", reason: silence };

  const from = new Date(
    Math.max(input.now.getTime(), input.window.notBefore.getTime()),
  );
  const sendAt = input.ignoreHours
    ? from
    : nextAllowedTime(from, input.guest.timezone, input.policy);
  if (sendAt > input.window.notAfter)
    return { decision: "rejected", reason: "outside_window" };

  const ladder = input.purpose === "service" ? SERVICE_LADDER : CHANNEL_LADDER;
  const blocked = new Set<Why>();
  for (const channel of ladder) {
    if (!input.allowedChannels.includes(channel)) continue;
    const check = checkChannel(channel, input, sendAt);
    if (!check.ok) {
      blocked.add(check.why);
      continue;
    }
    const ev = evFor(input, channel, check.costMicros);
    const base = {
      decision: "scheduled" as const,
      channel,
      costMicros: check.costMicros,
      countsAsMarketing: check.countsAsMarketing,
      expectedValueCents: ev,
    };
    if (input.purpose !== "marketing" || !check.countsAsMarketing)
      return { ...base, sendAt };
    const slot = findSlot(input, sendAt, ev);
    if (!slot.ok) return { decision: "rejected", reason: slot.reason };
    return {
      ...base,
      sendAt: slot.sendAt,
      ...(slot.replaces ? { replaces: slot.replaces } : {}),
    };
  }
  for (const [why, reason] of WHY_ORDER)
    if (blocked.has(why)) return { decision: "rejected", reason };
  return { decision: "rejected", reason: "no_channel" };
}

type LogLike = {
  channel: ContactChannel | null;
  purpose: ContactPurpose;
  decision: string;
  send_at: string | null;
  created_at: string;
};

/** Suma a los topes: marketing enviado o programado que no sea respuesta ni anuncio. */
export function countsTowardCaps(r: LogLike): boolean {
  if (r.purpose !== "marketing") return false;
  if (r.decision !== "scheduled" && r.decision !== "sent") return false;
  return (
    !!r.channel &&
    r.channel !== "whatsapp_session" &&
    r.channel !== "retargeting"
  );
}

/** Cuenta los contactos que suman a los topes a partir de filas de contact_log. */
export function countRecent(
  rows: readonly LogLike[],
  now: Date,
): RecentContacts {
  const week = now.getTime() - 7 * DAY_MS;
  const month = now.getTime() - 30 * DAY_MS;
  const out: RecentContacts = {
    marketingLast7d: 0,
    marketingLast30d: 0,
    whatsappMarketingLast30d: 0,
  };
  for (const r of rows) {
    if (!countsTowardCaps(r)) continue;
    const at = new Date(r.send_at ?? r.created_at).getTime();
    if (at >= month) out.marketingLast30d++;
    if (at >= week) out.marketingLast7d++;
    if (at >= month && r.channel === "whatsapp_template_marketing")
      out.whatsappMarketingLast30d++;
  }
  return out;
}

/** Los mensajes de marketing que ocupan lugar (para la competencia del mismo día). */
export function marketingSlotsFrom(
  rows: readonly (LogLike & {
    id: string;
    expected_value_cents: number | null;
  })[],
  now: Date,
): MarketingSlot[] {
  return rows.filter(countsTowardCaps).map((r) => {
    const sendAt = new Date(r.send_at ?? r.created_at);
    return {
      id: r.id,
      sendAt,
      expectedValueCents:
        r.expected_value_cents === null ? null : Number(r.expected_value_cents),
      pending: r.decision === "scheduled" && sendAt.getTime() > now.getTime(),
    };
  });
}

export type PolicyRow = {
  weekly_cap: number;
  monthly_cap: number;
  whatsapp_marketing_monthly_cap: number;
  send_from: string;
  send_to: string;
  ev_threshold_multiplier?: number | null;
  pressure_threshold?: number | null;
  channel_costs?: unknown;
};

/** Política del hotel desde contact_policies (o los valores iniciales). */
export function policyFrom(row: PolicyRow | null): ContactPolicy {
  if (!row) return DEFAULT_POLICY;
  const costs =
    row.channel_costs && typeof row.channel_costs === "object"
      ? (row.channel_costs as Record<string, unknown>)
      : {};
  const retargeting = Number(costs.retargeting_micros);
  return {
    ...DEFAULT_POLICY,
    weeklyCap: row.weekly_cap,
    monthlyCap: row.monthly_cap,
    whatsappMarketingMonthlyCap: row.whatsapp_marketing_monthly_cap,
    sendFrom: row.send_from.slice(0, 5),
    sendTo: row.send_to.slice(0, 5),
    evThresholdMultiplier: Number(
      row.ev_threshold_multiplier ?? DEFAULT_POLICY.evThresholdMultiplier,
    ),
    pressureThreshold: Number(
      row.pressure_threshold ?? DEFAULT_POLICY.pressureThreshold,
    ),
    retargetingCostMicros:
      Number.isFinite(retargeting) && retargeting >= 0
        ? retargeting
        : DEFAULT_POLICY.retargetingCostMicros,
  };
}
