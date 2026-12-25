// Seguimientos cuando la persona deja de contestar: hasta 2 por conversación, con o sin cotización.
// El primero retoma con una pregunta; el segundo pregunta si algo no la convenció. Cuanto más cerca
// está la fecha consultada, antes salen. Acá se calcula cuándo, se programan y se cancelan. El
// texto lo escribe la IA (src/ai/seller/followup.ts) y el envío lo hace la tarea
// src/trigger/quote-followups.ts, siempre por el motor de contacto.
// Se cancelan si el huésped contesta, paga, pide la baja, la oportunidad se pierde o una persona
// del equipo toma la conversación.
import type { SupabaseClient } from "@supabase/supabase-js";
import { nightsBetween } from "@/domain/booking/stay";
import { track } from "@/domain/events/track";
import { localHour, localToUtc, toLocalDateString } from "@/lib/dates";
import type { Database } from "@/lib/supabase/database.types";
import {
  botSettingsFrom,
  type BotSettings,
  type FollowupTier,
} from "./bot-settings";

type Db = SupabaseClient<Database>;

export const FOLLOWUP_STEPS = ["first", "second"] as const;
export type FollowupStep = (typeof FOLLOWUP_STEPS)[number];
export const MAX_FOLLOWUPS = 2;

export const CANCEL_REASONS = [
  "guest_replied",
  "paid",
  "opted_out",
  "quote_expired",
  "lost",
  "human_took_over",
  "manual",
  "replaced",
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

const HOUR = 3_600_000;

/** Cercanía de la fecha consultada. Sin fecha (o con una que ya pasó), la más tranquila. */
export function followupTier(
  checkIn: string | null,
  today: string,
): FollowupTier {
  if (!checkIn || checkIn < today) return "none";
  const days = nightsBetween(today, checkIn);
  if (days === 0) return "today";
  if (days <= 3) return "days3";
  if (days <= 7) return "days7";
  return "later";
}

/** Lleva una hora al horario permitido del hotel: si cae fuera, a la apertura más unos minutos. */
export function intoHours(
  at: Date,
  hours: { from: number; to: number },
  tz: string,
  randomMinutes: number,
): Date {
  const h = localHour(at, tz);
  if (h >= hours.from && h < hours.to) return at;
  const day = toLocalDateString(
    h < hours.from ? at : new Date(at.getTime() + 24 * HOUR),
    tz,
  );
  const open = localToUtc(day, `${String(hours.from).padStart(2, "0")}:00`, tz);
  return new Date(open.getTime() + randomMinutes * 60_000);
}

/**
 * Cuándo sale cada seguimiento. Con la fecha cerca (hasta 7 días) los dos van dentro de las 24 h
 * de WhatsApp: si el segundo no entra, se adelanta al último horario posible, y si queda pegado al
 * primero no sale. Con la fecha lejos o sin fecha, el segundo lo decide el motor de contacto.
 */
export function followupTimes(i: {
  now: Date;
  lastInboundAt: Date | null;
  checkIn: string | null;
  timezone: string;
  settings: BotSettings["followups"];
  randomMinutes: number;
}): { first: Date; second: Date | null } {
  const { settings: s, timezone: tz, now } = i;
  const tier = followupTier(i.checkIn, toLocalDateString(now, tz));
  const at = (h: number) =>
    intoHours(new Date(now.getTime() + h * HOUR), s, tz, i.randomMinutes);
  const first = at(s[tier].first);
  let second = at(s[tier].second);
  if (tier === "later" || tier === "none") return { first, second };
  const close = new Date(
    (i.lastInboundAt ?? now).getTime() + 24 * HOUR - 30 * 60_000,
  );
  if (second > close) {
    // Último momento con la ventana abierta y dentro del horario.
    second = close;
    const h = localHour(close, tz);
    if (h < s.from || h >= s.to) {
      const day = toLocalDateString(
        h < s.from ? new Date(close.getTime() - 24 * HOUR) : close,
        tz,
      );
      second = new Date(
        localToUtc(day, `${String(s.to - 1).padStart(2, "0")}:30`, tz),
      );
    }
  }
  return {
    first,
    second: second.getTime() - first.getTime() >= 2 * HOUR ? second : null,
  };
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const OPT_OUT = [
  /\bno me (escriban|escribas|contacten|contactes|molesten|jodan)\b/,
  /\bno me (manden|mandes|escriban|escribas) (mas|nada)\b/,
  /\bdej(en|a|e) de (escribirme|mandarme|molestar|escribir|mandar mensajes)/,
  /\b(dar|darme|denme|deme|quiero la|pido la|solicito la) de baja\b/,
  /\bdarme de baja\b/,
  /\bno quiero (recibir (mas )?(mensajes|promociones|nada)|que me (escriban|manden|contacten))/,
  /^(stop|baja|unsubscribe)$/,
];

/** El huésped pide que no le escriban más. */
export function isOptOutText(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = normalize(text).replace(/[.!¡¿?]+$/g, "");
  return OPT_OUT.some((re) => re.test(t));
}

/**
 * Plantillas para cuando la ventana de WhatsApp ya cerró (categoría marketing, a aprobar por Meta):
 * fuera de las 24 h WhatsApp no deja mandar texto libre. Sin precio ni link.
 */
export const FOLLOWUP_TEMPLATES: Record<
  FollowupStep,
  { name: string; body: string; variables: string[] }
> = {
  first: {
    name: "seguimiento_consulta_1",
    body: "Hola {{1}}, te escribo de {{2}} por tu consulta. ¿Querés que te vuelva a pasar disponibilidad y precio? Respondé este mensaje y lo vemos.",
    variables: ["nombre", "alojamiento"],
  },
  second: {
    name: "seguimiento_consulta_2",
    body: "Hola {{1}}, ¿hubo algo de la propuesta de {{2}} que no te convenció? Contame y busco otra opción.",
    variables: ["nombre", "alojamiento"],
  },
};

export const templateParams = (
  firstName: string | null,
  propertyName: string,
): string[] => [firstName ?? "buen día", propertyName];

/** Deja las plantillas de seguimiento como borrador del hotel (idempotente). */
export async function ensureFollowupTemplates(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<Map<FollowupStep, { id: string; status: string }>> {
  await db.from("message_templates").upsert(
    FOLLOWUP_STEPS.map((step) => ({
      org_id: orgId,
      property_id: propertyId,
      name: FOLLOWUP_TEMPLATES[step].name,
      language: "es_AR",
      // Meta clasifica el seguimiento de una cotización como marketing: busca que compre.
      category: "marketing",
      body: FOLLOWUP_TEMPLATES[step].body,
      variables: FOLLOWUP_TEMPLATES[step].variables,
      status: "draft",
    })),
    { onConflict: "property_id,name,language", ignoreDuplicates: true },
  );
  const { data } = await db
    .from("message_templates")
    .select("id, name, status")
    .eq("property_id", propertyId)
    .eq("language", "es_AR")
    .in(
      "name",
      FOLLOWUP_STEPS.map((s) => FOLLOWUP_TEMPLATES[s].name),
    );
  const out = new Map<FollowupStep, { id: string; status: string }>();
  for (const step of FOLLOWUP_STEPS) {
    const t = (data ?? []).find(
      (r) => r.name === FOLLOWUP_TEMPLATES[step].name,
    );
    if (t) out.set(step, { id: t.id, status: t.status });
  }
  return out;
}

// ---------- Programar y cancelar ----------

export type ScheduleResult =
  | { scheduled: number }
  | {
      scheduled: 0;
      skipped: "not_found" | "off" | "no_guest" | "not_open" | "paused" | "max";
    };

/**
 * Programa los seguimientos que le quedan a una conversación, contando desde ahora (el último
 * mensaje del hotel). Reemplaza los que estuvieran pendientes.
 */
export async function scheduleFollowups(
  db: Db,
  conversationId: string,
  now: Date = new Date(),
  /** Momento que acordó con la persona: ahí sale el primero, y el segundo respeta su distancia. */
  agreedAt: Date | null = null,
): Promise<ScheduleResult> {
  const { data: c } = await db
    .from("conversations")
    .select(
      "id, org_id, property_id, guest_id, bot_state, status, last_inbound_at, is_demo, properties(settings, timezone, is_demo), opportunities(id, stage, check_in, created_at)",
    )
    .eq("id", conversationId)
    .maybeSingle();
  if (!c?.properties) return { scheduled: 0, skipped: "not_found" };
  const settings = botSettingsFrom(c.properties.settings).followups;
  await cancelFollowups(db, { conversationId, reason: "replaced" });
  if (!settings.enabled) return { scheduled: 0, skipped: "off" };
  if (!c.guest_id) return { scheduled: 0, skipped: "no_guest" };
  if (c.bot_state !== "active") return { scheduled: 0, skipped: "paused" };
  const opp = [...c.opportunities].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )[0];
  if (
    c.status === "closed" ||
    !opp ||
    ["lost", "confirmed"].includes(opp.stage)
  )
    return { scheduled: 0, skipped: "not_open" };

  const [sent, quote, stay] = await Promise.all([
    db
      .from("quote_followups")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conversationId)
      .in("step", [...FOLLOWUP_STEPS])
      .eq("status", "sent")
      .gte("sent_at", new Date(now.getTime() - 30 * 24 * HOUR).toISOString()),
    db
      .from("quotes")
      .select("id, items")
      .eq("opportunity_id", opp.id)
      .eq("status", "sent")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .eq("guest_id", c.guest_id)
      .eq("property_id", c.property_id)
      .in("status", ["confirmed", "checked_in"])
      .gte("check_out", toLocalDateString(now, c.properties.timezone)),
  ]);
  if (stay.count) return { scheduled: 0, skipped: "not_open" };
  const done = sent.count ?? 0;
  if (done >= MAX_FOLLOWUPS) return { scheduled: 0, skipped: "max" };
  const items = quote.data?.items as { check_in?: string } | null | undefined;
  const times = followupTimes({
    now,
    lastInboundAt: c.last_inbound_at ? new Date(c.last_inbound_at) : null,
    checkIn: items?.check_in ?? opp.check_in,
    timezone: c.properties.timezone,
    settings,
    randomMinutes: 2 + Math.floor(Math.random() * 24),
  });
  if (agreedAt && agreedAt > now) {
    const gap = times.second
      ? Math.max(2 * HOUR, times.second.getTime() - times.first.getTime())
      : null;
    times.first = agreedAt;
    times.second = gap
      ? intoHours(
          new Date(agreedAt.getTime() + gap),
          settings,
          c.properties.timezone,
          0,
        )
      : null;
  }
  // Si ya salió uno, queda solo el segundo, con el tiempo del primero desde este mensaje.
  const due: [FollowupStep, Date | null][] = done
    ? [["second", times.first]]
    : [
        ["first", times.first],
        ["second", times.second],
      ];
  const rows = due.flatMap(([step, at]) =>
    at
      ? [
          {
            org_id: c.org_id,
            property_id: c.property_id,
            quote_id: quote.data?.id ?? null,
            opportunity_id: opp.id,
            conversation_id: conversationId,
            guest_id: c.guest_id,
            step,
            due_at: at.toISOString(),
            status: "scheduled",
            is_demo: Boolean(c.is_demo || c.properties?.is_demo),
          },
        ]
      : [],
  );
  const { error } = await db.from("quote_followups").insert(rows);
  // 23505: otro turno los programó al mismo tiempo.
  if (error && error.code !== "23505")
    throw new Error(`quote_followups: ${error.message}`);
  return { scheduled: error ? 0 : rows.length };
}

export type CancelTarget =
  | { quoteId: string; conversationId?: undefined }
  | { conversationId: string; quoteId?: undefined };

/** Cancela los pasos pendientes y anota el evento quote_followup_cancelled. Devuelve cuántos. */
export async function cancelFollowups(
  db: Db,
  target: CancelTarget & { reason: CancelReason },
): Promise<number> {
  let q = db
    .from("quote_followups")
    .update({ status: "cancelled", cancel_reason: target.reason })
    .eq("status", "scheduled");
  if (target.quoteId !== undefined) q = q.eq("quote_id", target.quoteId);
  else if (target.conversationId !== undefined)
    q = q.eq("conversation_id", target.conversationId);
  else return 0;
  // Un precio vencido no corta los seguimientos de la charla: antes de mandar se vuelve a cotizar.
  if (target.reason === "quote_expired")
    q = q.not("step", "in", "(first,second)");
  const { data, error } = await q.select(
    "id, org_id, property_id, guest_id, quote_id, step",
  );
  if (error) throw new Error(`quote_followups: ${error.message}`);
  const rows = data ?? [];
  if (rows.length)
    await track(
      db,
      rows.map((r) => ({
        orgId: r.org_id,
        propertyId: r.property_id,
        guestId: r.guest_id,
        name: "quote_followup_cancelled" as const,
        dedupKey: `fu-cancel:${r.id}`,
        source: "system" as const,
        properties: {
          quote_id: r.quote_id,
          step: r.step,
          reason: target.reason,
        },
      })),
    );
  return rows.length;
}

/**
 * Llega un mensaje del huésped: se cancelan los seguimientos de esa conversación. Si el mensaje
 * pide que no le escriban más, además se registra la baja de WhatsApp y el evento opt_out.
 */
export async function cancelFollowupsForInbound(
  db: Db,
  jobs: readonly { conversationId: string; messageId: string }[],
): Promise<void> {
  const byConversation = new Map<string, string[]>();
  for (const j of jobs)
    byConversation.set(j.conversationId, [
      ...(byConversation.get(j.conversationId) ?? []),
      j.messageId,
    ]);
  for (const [conversationId, messageIds] of byConversation) {
    const { count } = await db
      .from("quote_followups")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conversationId)
      .eq("status", "scheduled");
    const { data: msgs } = await db
      .from("messages")
      .select("id, body, transcript")
      .in("id", messageIds);
    const optOut = (msgs ?? []).some(
      (m) => isOptOutText(m.body) || isOptOutText(m.transcript),
    );
    if (optOut)
      await registerOptOut(db, conversationId, messageIds[0] ?? conversationId);
    if (!count) continue;
    await cancelFollowups(db, {
      conversationId,
      reason: optOut ? "opted_out" : "guest_replied",
    });
  }
}

/** Baja de WhatsApp de marketing pedida en la conversación. Nunca más por ese canal. */
async function registerOptOut(
  db: Db,
  conversationId: string,
  ref: string,
): Promise<void> {
  const { data: c } = await db
    .from("conversations")
    .select("org_id, property_id, guest_id, channel")
    .eq("id", conversationId)
    .maybeSingle();
  if (!c?.guest_id) return;
  const channel = c.channel === "email" ? "email" : "whatsapp";
  const { data: already } = await db
    .from("suppressions")
    .select("id")
    .eq("guest_id", c.guest_id)
    .eq("channel", channel)
    .limit(1);
  if (!already?.length)
    await db.from("suppressions").insert({
      org_id: c.org_id,
      guest_id: c.guest_id,
      channel,
      reason: "unsubscribe",
    });
  await track(db, {
    orgId: c.org_id,
    propertyId: c.property_id,
    guestId: c.guest_id,
    name: "opt_out",
    dedupKey: `opt_out:${ref}`,
    source: "system",
    channel,
    properties: { conversation_id: conversationId, how: "message" },
  });
}
