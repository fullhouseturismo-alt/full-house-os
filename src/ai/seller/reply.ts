// Un turno del vendedor IA en una conversación: decide si le toca responder (modo, pausa por
// persona, tope de gasto, audio sin transcribir, bucle), arma el contexto, le pide la respuesta a
// compose.ts y, según el modo, deja borrador o envía.
import * as Sentry from "@sentry/nextjs";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  botSettingsFrom,
  effectiveMode,
  replyDelaySeconds,
  type BotMode,
  type BotSettings,
} from "@/domain/sales/bot-settings";
import { addDays } from "@/domain/booking/stay";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { satisfactionSettings } from "@/domain/satisfaction/settings";
import { withinAiBudget, type Transport } from "@/ai/client";
import { SELLER_PROMPT_VERSION, type PropertyFacts } from "@/ai/prompts/seller";
import { scheduleFollowups } from "@/domain/sales/followups";
import {
  channelIntegration,
  sendToConversation,
  type SendContent,
} from "@/integrations/channels";
import { appUrl } from "@/integrations/mercadopago/index";
import { notifyManager } from "@/integrations/notify-manager";
import { markReadWithTyping } from "@/integrations/whatsapp/client";
import { CONVERSATION_CHANNEL, OPPORTUNITY_STAGE } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";
import type { Database } from "@/lib/supabase/database.types";
import { calendarText } from "./calendar";
import {
  composeReply,
  localDate,
  localNow,
  quoteLine,
  SLOW_TEXT,
  type Composed,
  type MessageParam,
} from "./compose";
import { usableFirstName } from "./names";
import { guestLang, readFailure } from "./read-failure";
import {
  dayLabel,
  emptyEffects,
  methodLabel,
  registerQuotesSent,
  type KnownQuote,
  type SellerContext,
} from "./tools";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

const HISTORY_LIMIT = 40;
const MAX_IMAGES = 2;

/** Herramientas con las que el copiloto puede mandar solo (preguntas frecuentes y cotización simple). */
const COPILOT_SAFE = new Set([
  "check_availability",
  "nearest_alternatives",
  "build_quote",
  "create_payment_link",
  "send_photos",
  "note_for_team",
  "agree_followup",
  "get_sales_levers",
  "update_guest_profile",
  "set_opportunity_stage",
  "log_objection",
]);

/** Gasto de IA por conversación en 7 días: aviso y corte, en millonésimas de dólar. */
export const COST_ALERT_MICROS = 500_000;
export const COST_CAP_MICROS = 1_000_000;

/** Bucle: el mismo mensaje 3 veces seguidas, o un ritmo que una persona no puede seguir. */
export function looksLikeLoop(
  rows: {
    direction: string;
    sender_type: string;
    body: string | null;
    sent_at: string;
  }[],
  now: Date,
): boolean {
  const texts = rows
    .filter((m) => m.direction === "in")
    .slice(-3)
    .map((m) => (m.body ?? "").trim().toLowerCase());
  if (texts.length === 3 && texts[0]!.length > 3 && new Set(texts).size === 1)
    return true;
  const since = now.getTime() - 10 * 60_000;
  return (
    rows.filter((m) => m.sender_type === "ai" && Date.parse(m.sent_at) > since)
      .length >= 20
  );
}

export type TurnOutcome =
  | {
      status: "skipped";
      reason:
        | "mode_off"
        | "not_awaiting"
        | "budget"
        | "waiting_transcript"
        | "not_found"
        | "superseded"
        | "loop"
        | "cost_cap";
    }
  | {
      status: "drafted" | "sent";
      messages: string[];
      handoff: boolean;
      mode: BotMode;
    }
  | { status: "failed"; reason: string };

export type TurnOptions = {
  transport?: Transport;
  now?: Date;
  /** Saltea la demora humana (pruebas). */
  skipDelay?: boolean;
  /** Si llega, el turno solo corre si este sigue siendo el último mensaje entrante (agrupar mensajes). */
  triggerMessageId?: string;
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function loadFacts(
  raw: Db,
  property: {
    id: string;
    name: string;
    city: string | null;
    timezone: string;
    currency: string;
  },
  channel: string,
  settings: BotSettings,
  today: string,
): Promise<PropertyFacts> {
  const db = strictReads(raw);
  const currency = property.currency === "USD" ? "USD" : "ARS";
  const until = addDays(today, 90);
  const [knowledge, policies, types, plans, rates, rules, offers, hotel] =
    await Promise.all([
      db
        .from("knowledge_items")
        .select("topic, title, content")
        .eq("property_id", property.id)
        .order("topic")
        .order("title"),
      db
        .from("policies")
        .select("topic, text")
        .eq("property_id", property.id)
        .order("topic"),
      db
        .from("unit_types")
        .select(
          "id, name, description, amenities, max_adults, max_children, max_occupancy",
        )
        .eq("property_id", property.id)
        .order("sort_order"),
      db
        .from("rate_plans")
        .select("name, deposit_pct, includes, refundable")
        .eq("property_id", property.id)
        .eq("active", true)
        .order("name"),
      fetchAllPages((a, b) =>
        db
          .from("rates")
          .select("unit_type_id, price_cents")
          .eq("property_id", property.id)
          .gte("date", today)
          .lte("date", until)
          .order("id")
          .range(a, b),
      ),
      db
        .from("payment_price_rules")
        .select("method, adjustment_pct")
        .eq("property_id", property.id),
      db
        .from("offers")
        .select("name, price_cents")
        .eq("property_id", property.id)
        .eq("active", true)
        .order("name")
        .limit(10),
      db
        .from("properties")
        .select("slug, settings")
        .eq("id", property.id)
        .maybeSingle(),
    ]);
  const engine = bookingEngineSettings(hotel.data?.settings);
  const web =
    settings.hotel.web ||
    (engine.enabled && hotel.data
      ? engine.domain
        ? `https://${engine.domain}`
        : `${appUrl()}/r/${hotel.data.slug}`
      : "");
  const unitTypes = (types.data ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    description: u.description,
    amenities: z.array(z.string()).catch([]).parse(u.amenities),
    maxAdults: u.max_adults,
    maxChildren: u.max_children,
    maxOccupancy: u.max_occupancy,
  }));
  // Resumen de precios por noche de los próximos 90 días: orientativo, el precio real sale de build_quote.
  const summary = unitTypes
    .map((u) => {
      const prices = (rates.data ?? [])
        .filter((r) => r.unit_type_id === u.id)
        .map((r) => Number(r.price_cents));
      if (!prices.length) return null;
      return `${u.name}: de ${formatMoney(Math.min(...prices), currency)} a ${formatMoney(Math.max(...prices), currency)} por noche`;
    })
    .filter(Boolean);
  const methods = ["Mercado Pago (link de pago)"];
  if (settings.bank_transfer) methods.push("transferencia bancaria");
  for (const r of rules.data ?? [])
    methods.push(
      Number(r.adjustment_pct)
        ? `${methodLabel(r.method)}: ${Math.abs(Number(r.adjustment_pct))}% ${Number(r.adjustment_pct) > 0 ? "más" : "menos"} sobre el total (el total exacto sale de payment_options en build_quote)`
        : methodLabel(r.method),
    );
  return {
    name: property.name,
    city: property.city,
    timezone: property.timezone,
    currency,
    channelLabel:
      CONVERSATION_CHANNEL[channel as keyof typeof CONVERSATION_CHANNEL] ??
      channel,
    knowledge: knowledge.data ?? [],
    policies: policies.data ?? [],
    unitTypes,
    ratePlans: (plans.data ?? []).map((p) => ({
      name: p.name,
      depositPct: Number(p.deposit_pct),
      includes: p.includes,
      refundable: p.refundable,
    })),
    rateSummary: summary.length
      ? `Precios orientativos por noche (próximos 90 días; el precio real sale siempre de build_quote): ${summary.join("; ")}.`
      : "Sin tarifas cargadas para los próximos 90 días.",
    paymentMethods: methods.join(", "),
    extras: (offers.data ?? []).map((o) => ({
      name: o.name,
      price: formatMoney(Number(o.price_cents), currency),
    })),
    web: web || null,
    reviewsUrl: satisfactionSettings(hotel.data?.settings).review_url || null,
  };
}

export type HistoryRow = {
  id: string;
  direction: string;
  sender_type: string;
  body: string | null;
  media_type: string | null;
  media_path: string | null;
  transcript: string | null;
  draft_status: string | null;
  meta: unknown;
};

const metaOf = (m: { meta: unknown }) =>
  z.record(z.string(), z.unknown()).catch({}).parse(m.meta);

const MEDIA_LABEL: Record<string, string> = {
  image: "Imagen",
  sticker: "Sticker",
  video: "Video",
  document: "Documento",
};

/** Historial para Claude: mensajes del huésped como user y del hotel como assistant. */
export async function buildHistory(
  db: Db,
  rows: HistoryRow[],
): Promise<MessageParam[]> {
  const usable = rows.filter(
    (m) =>
      m.sender_type !== "system" &&
      (m.direction === "in" ||
        !m.draft_status ||
        m.draft_status === "approved" ||
        m.draft_status === "edited"),
  );
  const imageIds = new Set(
    usable
      .filter(
        (m) => m.direction === "in" && m.media_type === "image" && m.media_path,
      )
      .slice(-MAX_IMAGES)
      .map((m) => m.id),
  );
  const out: MessageParam[] = [];
  for (const m of usable) {
    const role = m.direction === "in" ? "user" : "assistant";
    const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
    if (m.media_type === "audio")
      blocks.push({
        type: "text",
        text: `[Audio${metaOf(m).transcript_doubtful ? ", transcripción dudosa" : ""}] ${m.transcript ?? "(sin transcribir)"}`,
      });
    if (
      m.media_type === "image" &&
      m.media_path &&
      imageIds.has(m.id) &&
      role === "user"
    ) {
      const { data } = await db.storage.from("media").download(m.media_path);
      if (data && data.size < 4_500_000) {
        const type =
          data.type === "image/png" ||
          data.type === "image/webp" ||
          data.type === "image/gif"
            ? data.type
            : "image/jpeg";
        blocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: type,
            data: Buffer.from(await data.arrayBuffer()).toString("base64"),
          },
        });
      } else
        blocks.push({ type: "text", text: "[Imagen que no se pudo abrir]" });
    } else if (m.media_type && m.media_type !== "audio")
      blocks.push({
        type: "text",
        text: `[${MEDIA_LABEL[m.media_type] ?? "Archivo"}]`,
      });
    if (m.body) blocks.push({ type: "text", text: m.body });
    if (!blocks.length) continue;
    const prev = out.at(-1);
    if (prev && prev.role === role && Array.isArray(prev.content))
      prev.content.push(...blocks);
    else out.push({ role, content: blocks });
  }
  while (out[0] && out[0].role !== "user") out.shift();
  return out;
}

/** Lo que el vendedor sabe de la persona. El nombre de WhatsApp solo si parece un nombre. */
export function guestLine(
  g: {
    first_name: string | null;
    display_name: string | null;
    city: string | null;
    children_ages: number[] | null;
    has_pets: boolean | null;
    stays_count: number;
  } | null,
): string {
  if (!g) return "desconocido, sin nombre";
  const name = usableFirstName(g.first_name) ?? usableFirstName(g.display_name);
  return [
    name ? `se llama ${name}` : "sin nombre: no uses ninguno",
    g.city ? `de ${g.city}` : null,
    g.stays_count ? `ya se hospedó ${g.stays_count} veces` : "primera vez",
    g.has_pets ? "viaja con mascota" : null,
    g.children_ages?.length
      ? `chicos de ${g.children_ages.join(", ")} años`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
}

const QuoteItems = z.object({
  unit_type_id: z.string().nullish(),
  unit_type: z.string(),
  check_in: z.string(),
  check_out: z.string(),
  adults: z.number(),
  children: z.number().default(0),
  children_ages: z.array(z.number()).nullish(),
  rate_plan_id: z.string().nullish(),
  normal_cents: z.number().nullish(),
});

/** Últimas cotizaciones del vendedor que la persona recibió en los últimos 30 días. */
export async function knownQuotes(
  db: Db,
  guestId: string | null,
  propertyId: string,
  history: HistoryRow[],
  now: Date,
): Promise<KnownQuote[]> {
  if (!guestId) return [];
  const { data } = await strictReads(db)
    .from("quotes")
    .select(
      "id, items, total_cents, deposit_cents, valid_until, payment_link_expires_at, status",
    )
    .eq("guest_id", guestId)
    .eq("property_id", propertyId)
    .eq("created_by_type", "ai")
    .gte("created_at", new Date(now.getTime() - 30 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(5);
  // Las de un borrador descartado nunca le llegaron.
  const discarded = new Set(
    history
      .filter((m) => m.draft_status === "rejected")
      .flatMap((m) => z.array(z.string()).catch([]).parse(metaOf(m).quote_ids)),
  );
  return (data ?? []).flatMap((q) => {
    const i = QuoteItems.safeParse(q.items);
    if (!i.success || discarded.has(q.id)) return [];
    return [
      {
        id: q.id,
        unitTypeId: i.data.unit_type_id ?? null,
        unitType: i.data.unit_type,
        checkIn: i.data.check_in,
        checkOut: i.data.check_out,
        adults: i.data.adults,
        children: i.data.children,
        childrenAges: i.data.children_ages ?? [],
        totalCents: Number(q.total_cents),
        depositCents: Number(q.deposit_cents),
        validUntil: q.valid_until,
        linkExpiresAt: q.payment_link_expires_at,
        paid: q.status === "paid",
        ratePlanId: i.data.rate_plan_id ?? null,
        normalCents: i.data.normal_cents ?? null,
      },
    ];
  });
}

/** Reserva vigente o próxima: con ella el vendedor pasa a modo estadía. */
async function currentReservation(
  db: Db,
  guestId: string | null,
  propertyId: string,
  today: string,
): Promise<string | null> {
  if (!guestId) return null;
  const { data } = await strictReads(db)
    .from("reservations")
    .select("status, check_in, check_out, unit_types(name)")
    .eq("guest_id", guestId)
    .eq("property_id", propertyId)
    .in("status", ["confirmed", "checked_in"])
    .gte("check_out", today)
    .order("check_in")
    .limit(1)
    .maybeSingle();
  if (!data) return null;
  return `sí, ${data.unit_types?.name ?? "una unidad"}, del ${dayLabel(data.check_in)} al ${dayLabel(data.check_out)}, ${data.status === "checked_in" ? "está alojada ahora" : "confirmada, todavía no llegó"}`;
}

/** Gasto de IA de esta conversación en los últimos 7 días. */
async function conversationCost(
  db: Db,
  conversationId: string,
  now: Date,
): Promise<number> {
  const { data } = await db
    .from("ai_runs")
    .select("cost_micros")
    .eq("conversation_id", conversationId)
    .gte("created_at", new Date(now.getTime() - 7 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(1000);
  return (data ?? []).reduce((s, r) => s + Number(r.cost_micros), 0);
}

/** ¿Escribió de nuevo el huésped (solo si `checkGuest`) o tomó la charla una persona? */
async function overtaken(
  db: Db,
  conversationId: string,
  lastInAt: string | null,
  started: Date,
  checkGuest: boolean,
): Promise<boolean> {
  const guest =
    checkGuest && lastInAt
      ? db
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("conversation_id", conversationId)
          .eq("direction", "in")
          .gt("sent_at", lastInAt)
      : null;
  const [g, h, c] = await Promise.all([
    guest,
    db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conversationId)
      .eq("direction", "out")
      .eq("sender_type", "human")
      .gt("created_at", started.toISOString()),
    db
      .from("conversations")
      .select("bot_state")
      .eq("id", conversationId)
      .maybeSingle(),
  ]);
  return Boolean(
    g?.count || h.count || c.data?.bot_state === "paused_by_human",
  );
}

/** El turno no salió: lo cotizado no le llegó a nadie y el link que se armó no cuenta como mandado. */
async function dropQuotes(db: Db, ctx: SellerContext): Promise<void> {
  if (ctx.effects.priceMatchIds.length)
    await db.from("price_matches").delete().in("id", ctx.effects.priceMatchIds);
  if (ctx.effects.quoteIds.length)
    await db.from("quotes").delete().in("id", ctx.effects.quoteIds);
  if (ctx.effects.linkedQuoteIds.length)
    await db
      .from("quotes")
      .update({ payment_link: null, payment_link_expires_at: null })
      .in("id", ctx.effects.linkedQuoteIds)
      .eq("status", "sent");
}

export async function runSellerTurn(
  db: Db,
  conversationId: string,
  opts: TurnOptions = {},
): Promise<TurnOutcome> {
  const now = opts.now ?? new Date();
  const { data: conv } = await db
    .from("conversations")
    .select(
      "id, org_id, property_id, guest_id, channel, bot_state, bot_mode_override, awaiting_reply, referral, properties(id, name, city, timezone, currency, settings, is_demo), guests(first_name, display_name, city, children_ages, has_pets, stays_count)",
    )
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv || !conv.properties)
    return { status: "skipped", reason: "not_found" };
  const property = conv.properties;
  const settings = botSettingsFrom(property.settings);

  const { data: rows } = await db
    .from("messages")
    .select(
      "id, direction, sender_type, body, media_type, media_path, transcript, draft_status, sent_at, external_id, sender_user_id, meta",
    )
    .eq("conversation_id", conversationId)
    .order("sent_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  const history = [...(rows ?? [])].reverse();
  const lastIn = [...history].reverse().find((m) => m.direction === "in");
  if (opts.triggerMessageId && lastIn && lastIn.id !== opts.triggerMessageId)
    return { status: "skipped", reason: "superseded" };

  const lastHuman = [...history]
    .reverse()
    .find(
      (m) =>
        m.direction === "out" && m.sender_type === "human" && !m.draft_status,
    );
  const { mode, resumeBot } = effectiveMode(
    settings.mode,
    {
      bot_mode_override: conv.bot_mode_override,
      bot_state: conv.bot_state,
      last_human_at: lastHuman?.sent_at ?? null,
    },
    now,
    settings.human_pause_hours,
  );
  if (mode === "off") return { status: "skipped", reason: "mode_off" };
  if (!conv.awaiting_reply)
    return { status: "skipped", reason: "not_awaiting" };
  if (
    history.some(
      (m) =>
        m.direction === "out" &&
        m.draft_status === "proposed" &&
        lastIn &&
        m.sent_at > lastIn.sent_at,
    )
  )
    return { status: "skipped", reason: "not_awaiting" };
  if (
    history.some(
      (m) => m.direction === "in" && m.media_type === "audio" && !m.transcript,
    )
  )
    return { status: "skipped", reason: "waiting_transcript" };
  if (!(await withinAiBudget(db, conv.org_id, conv.property_id)))
    return { status: "skipped", reason: "budget" };
  const tz = property.timezone || "America/Argentina/Buenos_Aires";
  const guestName = conv.guests?.display_name ?? "un huésped";
  const notify = (
    kind: "draft" | "handoff" | "alert",
    text: string,
    urgent = false,
  ) =>
    notifyManager(db, {
      orgId: conv.org_id,
      propertyId: conv.property_id,
      conversationId,
      guestId: conv.guest_id,
      kind,
      managerPhone: settings.manager_phone,
      text,
      canWait: urgent ? undefined : { now, timezone: tz },
    });
  const pauseBot = () =>
    db
      .from("conversations")
      .update({ bot_state: "handoff_requested" })
      .eq("id", conversationId);

  if (looksLikeLoop(history, now)) {
    await pauseBot();
    await notify(
      "handoff",
      `Frené al asistente con ${guestName}: se repiten los mensajes, puede ser otro bot. Miralo en la bandeja.`,
    );
    return { status: "skipped", reason: "loop" };
  }
  const spent = await conversationCost(db, conversationId, now);
  if (spent >= COST_CAP_MICROS) {
    await pauseBot();
    await notify(
      "handoff",
      `La charla con ${guestName} es mucho más larga de lo normal y el asistente frenó por costo. Seguila vos desde la bandeja.`,
    );
    return { status: "skipped", reason: "cost_cap" };
  }
  if (resumeBot)
    await db
      .from("conversations")
      .update({ bot_state: "active" })
      .eq("id", conversationId);

  const { data: opp } = await db
    .from("opportunities")
    .select(
      "id, stage, check_in, check_out, adults, children, children_ages, occasion",
    )
    .eq("conversation_id", conversationId)
    .not("stage", "in", "(lost,confirmed)")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const today = localDate(now, tz);
  const effects = emptyEffects();
  // Sin las tarifas o las políticas no se contesta: el vendedor creería que no hay.
  const facts = await loadFacts(
    db,
    property,
    conv.channel,
    settings,
    today,
  ).catch((err: unknown) => {
    effects.readFailed = readFailure(err);
    if (!effects.readFailed) throw err;
    return null;
  });
  const referral = (conv.referral ?? null) as { headline?: string } | null;
  const g = conv.guests;
  const [known, reservation] = await Promise.all([
    knownQuotes(db, conv.guest_id, conv.property_id, history, now),
    currentReservation(db, conv.guest_id, conv.property_id, today),
  ]);

  const ctx: SellerContext = {
    db,
    orgId: conv.org_id,
    propertyId: conv.property_id,
    propertyName: property.name,
    currency: property.currency === "USD" ? "USD" : "ARS",
    isDemo: property.is_demo,
    today,
    conversationId,
    channel: conv.channel,
    guestId: conv.guest_id,
    opportunityId: opp?.id ?? null,
    settings,
    effects,
    now,
    timezone: tz,
    known,
  };

  // WhatsApp: marca de leído con "escribiendo..." mientras se arma la respuesta.
  if (conv.channel === "whatsapp" && lastIn?.external_id && mode !== "shadow") {
    const integration = await channelIntegration(db, conv, "whatsapp");
    if (integration)
      await markReadWithTyping(db, integration, lastIn.external_id).catch(
        () => undefined,
      );
  }

  const messages = await buildHistory(db, history);
  if (!messages.length) return { status: "skipped", reason: "not_awaiting" };
  const inbound = history.filter((m) => m.direction === "in");
  const started = new Date();
  let composed: Composed;
  try {
    composed = await composeReply({
      ctx,
      facts,
      messages,
      state: {
        now: `${localNow(now, tz)} (hoy es ${today})`,
        timezone: tz,
        calendar: calendarText(today),
        guest: guestLine(g),
        opportunity: opp
          ? [
              OPPORTUNITY_STAGE[opp.stage],
              opp.check_in ? `del ${opp.check_in} al ${opp.check_out}` : null,
              opp.adults ? `${opp.adults} adultos` : null,
              opp.children ? `${opp.children} chicos` : null,
              opp.occasion,
            ]
              .filter(Boolean)
              .join(", ")
          : "sin oportunidad abierta",
        quotes: known.map((q) => quoteLine(q, ctx.currency, now, tz)),
        reservation,
        referralHeadline: referral?.headline ?? null,
      },
      guestText: inbound.map((m) => m.body ?? m.transcript ?? "").join(" "),
      lastText: lastIn?.body ?? lastIn?.transcript ?? "",
      purpose: "seller_reply",
      conversationId,
      transport: opts.transport,
      onSlow:
        mode === "autopilot"
          ? async () => {
              await sendToConversation(db, {
                orgId: conv.org_id,
                conversationId,
                senderType: "ai",
                content: {
                  type: "text",
                  body: SLOW_TEXT[
                    guestLang(inbound.map((m) => m.body ?? "").join(" "))
                  ],
                },
              });
            }
          : undefined,
    });
  } catch (err) {
    await dropQuotes(db, ctx);
    return {
      status: "failed",
      reason: err instanceof Error ? err.message : "Error desconocido",
    };
  }
  const { replies, runId: lastRunId } = composed;
  if (
    spent < COST_ALERT_MICROS &&
    spent + composed.costMicros >= COST_ALERT_MICROS
  )
    await notify(
      "alert",
      `La charla con ${guestName} ya gastó más de lo normal en IA. Si pasa del doble, el asistente frena y te avisa.`,
    );

  // Modo de entrega.
  const copilotCanSend =
    !ctx.effects.handoff &&
    !ctx.effects.needsConfirmation &&
    ctx.effects.toolsUsed.every((t) => COPILOT_SAFE.has(t));
  const send =
    composed.ok &&
    (mode === "autopilot" ||
      // El texto fijo no promete ningún precio: en copiloto también sale solo.
      (mode === "copilot" && (copilotCanSend || !!effects.readFailed)));

  // Antes de contestar: si mientras tanto escribió de nuevo o contestó una persona, este turno no
  // sale. Si fue el huésped, responde a todo junto el turno de su último mensaje.
  if (send && !opts.skipDelay)
    await sleep(replyDelaySeconds(replies[0]!, settings.reply_delay) * 1000);
  if (
    await overtaken(db, conversationId, lastIn?.sent_at ?? null, started, true)
  ) {
    await dropQuotes(db, ctx);
    return { status: "skipped", reason: "superseded" };
  }

  if (ctx.effects.handoff) {
    const urgent = ctx.effects.handoff.urgency === "alta";
    await pauseBot();
    await notify(
      "handoff",
      `${guestName} necesita una persona (${urgent ? "urgente" : "normal"}). ${ctx.effects.handoff.summary}`,
      urgent,
    );
  }

  if (!send) {
    const meta = {
      ai_run_id: lastRunId,
      quote_ids: ctx.effects.quoteIds,
      filter_problems: composed.problems,
      mode,
      prompt_version: SELLER_PROMPT_VERSION,
      ...(effects.followupAt
        ? { followup_at: effects.followupAt.toISOString() }
        : {}),
    };
    await db.from("messages").insert(
      replies.map((body, i) => ({
        org_id: conv.org_id,
        conversation_id: conversationId,
        direction: "out",
        sender_type: "ai" as const,
        body,
        draft_status: "proposed",
        status: "queued",
        ai_run_id: lastRunId,
        sent_at: new Date(now.getTime() + i).toISOString(),
        meta: {
          ...meta,
          part: i + 1,
          ...(i === replies.length - 1 && effects.photos.length
            ? { photos: effects.photos }
            : {}),
        },
      })),
    );
    await registerQuotesSent(ctx);
    if (!ctx.effects.handoff) {
      await notify(
        "draft",
        `Borrador para ${guestName}: "${replies.join(" ").slice(0, 300)}". Respondé 1 para mandarlo o revisalo en la bandeja.`,
      );
    }
    return {
      status: "drafted",
      messages: replies,
      handoff: Boolean(ctx.effects.handoff),
      mode,
    };
  }

  const deliver = (content: SendContent) =>
    sendToConversation(db, {
      orgId: conv.org_id,
      conversationId,
      senderType: "ai",
      content,
    });
  for (const [i, body] of replies.entries()) {
    if (i > 0) {
      if (!opts.skipDelay)
        await sleep(replyDelaySeconds(body, settings.reply_delay) * 1000);
      if (await overtaken(db, conversationId, null, started, false)) break;
    }
    const r = await deliver({ type: "text", body });
    if (!r.ok) {
      if (i === 0) await dropQuotes(db, ctx);
      return { status: "failed", reason: r.reason };
    }
  }
  for (const p of effects.photos) await deliver({ type: "image", ...p });
  await registerQuotesSent(ctx);
  await scheduleFollowups(db, conversationId, now, effects.followupAt).catch(
    (err: unknown) =>
      Sentry.captureException(err, { tags: { area: "seguimientos" } }),
  );
  return {
    status: "sent",
    messages: replies,
    handoff: Boolean(ctx.effects.handoff),
    mode,
  };
}
