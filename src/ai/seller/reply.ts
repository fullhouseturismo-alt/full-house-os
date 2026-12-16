// Un turno del vendedor IA en una conversación: decide si le toca responder (modo, pausa por
// persona, tope de gasto, audio sin transcribir), arma el contexto, corre el bucle de
// herramientas (máximo 6 vueltas), filtra la salida y, según el modo, deja borrador o envía.
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  botSettingsFrom,
  effectiveMode,
  replyDelaySeconds,
  type BotMode,
  type BotSettings,
} from "@/domain/sales/bot-settings";
import { addDays } from "@/domain/booking/stay";
import {
  callClaude,
  modelFor,
  withinAiBudget,
  type Transport,
} from "@/ai/client";
import {
  SELLER_PROMPT_VERSION,
  sellerStatePrompt,
  sellerStaticPrompt,
  type PropertyFacts,
} from "@/ai/prompts/seller";
import {
  channelIntegration,
  sendToConversation,
} from "@/integrations/channels";
import { notifyManager } from "@/integrations/notify-manager";
import { markReadWithTyping } from "@/integrations/whatsapp/client";
import { CONVERSATION_CHANNEL, OPPORTUNITY_STAGE } from "@/lib/labels";
import { formatMoney } from "@/lib/money";
import { fetchAllPages } from "@/lib/supabase/pages";
import type { Database } from "@/lib/supabase/database.types";
import { filterReply } from "./filter";
import { failureText, readFailure } from "./read-failure";
import {
  emptyEffects,
  runSellerTool,
  SELLER_TOOLS,
  type SellerContext,
} from "./tools";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;
type MessageParam = Anthropic.Beta.BetaMessageParam;

export const MAX_TOOL_ROUNDS = 6;
const HISTORY_LIMIT = 40;
const MAX_IMAGES = 2;

/** Herramientas con las que el copiloto puede mandar solo (preguntas frecuentes y cotización simple). */
const COPILOT_SAFE = new Set([
  "check_availability",
  "nearest_alternatives",
  "build_quote",
  "create_payment_link",
  "get_sales_levers",
  "update_guest_profile",
  "set_opportunity_stage",
  "log_objection",
]);

export type TurnOutcome =
  | {
      status: "skipped";
      reason:
        | "mode_off"
        | "not_awaiting"
        | "budget"
        | "waiting_transcript"
        | "not_found"
        | "superseded";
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
  /** Tope de la demora humana, en segundos (sin Trigger.dev, para no pasar el límite de Vercel). */
  maxDelaySeconds?: number;
  /** Si llega, el turno solo corre si este sigue siendo el último mensaje entrante (agrupar mensajes). */
  triggerMessageId?: string;
};

function localDate(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function localNow(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);
}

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
  const [knowledge, policies, types, plans, rates, rules, offers] =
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
          "id, name, description, max_adults, max_children, max_occupancy",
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
    ]);
  const unitTypes = (types.data ?? []).map((u) => ({
    id: u.id,
    name: u.name,
    description: u.description,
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
      `${r.method}: ${Number(r.adjustment_pct) > 0 ? "+" : ""}${r.adjustment_pct}% sobre el total`,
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
  };
}

type HistoryRow = {
  id: string;
  direction: string;
  sender_type: string;
  body: string | null;
  media_type: string | null;
  media_path: string | null;
  transcript: string | null;
  draft_status: string | null;
};

/** Historial para Claude: mensajes del huésped como user y del hotel como assistant. */
async function buildHistory(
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
        text: `[Audio] ${m.transcript ?? "(sin transcribir)"}`,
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
        text: `[${m.media_type === "image" ? "Imagen" : "Archivo"}]`,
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

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n\n")
    .trim();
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
      "id, org_id, property_id, guest_id, channel, bot_state, bot_mode_override, awaiting_reply, referral, properties(id, name, city, timezone, currency, settings, is_demo), guests(display_name, city, children_ages, has_pets, stays_count)",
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
      "id, direction, sender_type, body, media_type, media_path, transcript, draft_status, sent_at, external_id, sender_user_id",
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

  const tz = property.timezone || "America/Argentina/Buenos_Aires";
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
  const system = (
    facts: PropertyFacts,
  ): Anthropic.Beta.BetaTextBlockParam[] => [
    {
      type: "text",
      text: sellerStaticPrompt(facts, settings),
      cache_control: { type: "ephemeral" },
    },
    {
      type: "text",
      text: sellerStatePrompt({
        now: `${localNow(now, tz)} (hoy es ${today})`,
        timezone: tz,
        guest: g
          ? [
              g.display_name ? `nombre ${g.display_name}` : "sin nombre",
              g.city ? `de ${g.city}` : null,
              g.stays_count
                ? `ya se hospedó ${g.stays_count} veces`
                : "primera vez",
              g.has_pets ? "viaja con mascota" : null,
              g.children_ages?.length
                ? `chicos de ${g.children_ages.join(", ")} años`
                : null,
            ]
              .filter(Boolean)
              .join(", ")
          : "desconocido",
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
        referralHeadline: referral?.headline ?? null,
      }),
    },
  ];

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
  const call = (facts: PropertyFacts, msgs: MessageParam[]) =>
    callClaude(
      {
        db,
        orgId: conv.org_id,
        propertyId: conv.property_id,
        conversationId,
        purpose: "seller_reply",
        transport: opts.transport,
      },
      {
        model: modelFor("seller"),
        max_tokens: 4000,
        system: system(facts),
        messages: msgs,
        tools: SELLER_TOOLS,
        effort: "low",
      },
    );

  let lastRunId: string | null = null;
  let final: Anthropic.Beta.BetaMessage | null = null;
  try {
    for (let round = 0; facts && round < MAX_TOOL_ROUNDS; round++) {
      // En la última vuelta se le pide que conteste ya, para no perder una cotización hecha.
      const { message, runId } = await call(
        facts,
        round === MAX_TOOL_ROUNDS - 1
          ? [
              ...messages,
              {
                role: "system",
                content:
                  "Es tu última vuelta: respondé ahora a la persona con lo que ya tenés (cotización y link incluidos), sin usar más herramientas.",
              },
            ]
          : messages,
      );
      lastRunId = runId;
      if (message.stop_reason === "refusal") {
        ctx.effects.handoff = {
          reason: "El modelo no pudo responder",
          urgency: "normal",
          summary: "La respuesta automática se cortó; revisar la conversación.",
        };
        final = null;
        break;
      }
      const toolUses = message.content.filter(
        (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
      );
      if (message.stop_reason !== "tool_use" || !toolUses.length) {
        final = message;
        break;
      }
      messages.push({
        role: "assistant",
        content: message.content as Anthropic.Beta.BetaContentBlockParam[],
      });
      const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
      for (const t of toolUses) {
        if (effects.readFailed) break;
        const { result, isError } = await runSellerTool(ctx, t.name, t.input);
        results.push({
          type: "tool_result",
          tool_use_id: t.id,
          content: JSON.stringify(result),
          is_error: isError || undefined,
        });
      }
      if (effects.readFailed) break;
      messages.push({ role: "user", content: results });
    }
  } catch (err) {
    return {
      status: "failed",
      reason: err instanceof Error ? err.message : "Error desconocido",
    };
  }

  // No se pudo leer un precio o un dato: texto fijo y sigue una persona.
  const failed = effects.readFailed;
  if (failed)
    effects.handoff = {
      reason: "Falló la lectura de un dato",
      urgency: "alta",
      summary:
        failed === "price"
          ? `No se pudo leer el precio o la disponibilidad. Le dijimos que se lo confirmamos en unos minutos. Preguntó: "${(lastIn?.body ?? lastIn?.transcript ?? "").slice(0, 200)}"`
          : `No se pudo leer un dato del alojamiento o de su reserva. Le dijimos que se lo confirmamos en unos minutos. Preguntó: "${(lastIn?.body ?? lastIn?.transcript ?? "").slice(0, 200)}"`,
    };

  // Texto final, con una sola regeneración si no pasa el filtro.
  let text = failed
    ? failureText(
        failed,
        history
          .filter((m) => m.direction === "in")
          .map((m) => m.body ?? m.transcript ?? "")
          .join(" "),
      )
    : final
      ? textOf(final)
      : "";
  // Si en el turno se generó un link de seña, la respuesta tiene que traerlo.
  const requiredLinks = failed ? [] : ctx.effects.paymentLinks;
  let filtered = filterReply(
    text || "Dejame confirmarlo con el equipo y te escribo en un rato.",
    { requiredLinks: text ? requiredLinks : [] },
  );
  if (!filtered.ok && final && facts) {
    const retry = await call(facts, [
      ...messages,
      {
        role: "assistant",
        content: final.content as Anthropic.Beta.BetaContentBlockParam[],
      },
      {
        role: "system",
        content: `Tu respuesta no se puede mandar así (${filtered.problems.join("; ")}). Reescribila cumpliendo CÓMO ESCRIBÍS: máximo 2 mensajes de 600 caracteres, sin markdown ni frases prohibidas, y si cotizaste, con la cotización y su link de pago.`,
      },
    ]).catch(() => null);
    if (retry) {
      lastRunId = retry.runId;
      text = textOf(retry.message);
      filtered = filterReply(text, { requiredLinks });
    }
  }
  const replies = filtered.messages.length
    ? filtered.messages
    : ["Dejame confirmarlo con el equipo y te escribo en un rato."];

  // Modo de entrega.
  const copilotCanSend =
    !ctx.effects.handoff &&
    !ctx.effects.needsConfirmation &&
    ctx.effects.toolsUsed.every((t) => COPILOT_SAFE.has(t));
  const send =
    filtered.ok &&
    (mode === "autopilot" ||
      // El texto fijo no promete ningún precio: en copiloto también sale solo.
      (mode === "copilot" && (copilotCanSend || !!failed)));
  const guestName = g?.display_name ?? "un huésped";

  if (ctx.effects.handoff) {
    await db
      .from("conversations")
      .update({ bot_state: "handoff_requested" })
      .eq("id", conversationId);
    await notifyManager(db, {
      orgId: conv.org_id,
      propertyId: conv.property_id,
      conversationId,
      guestId: conv.guest_id,
      kind: "handoff",
      managerPhone: settings.manager_phone,
      text: `${guestName} necesita una persona (${ctx.effects.handoff.urgency === "alta" ? "urgente" : "normal"}). ${ctx.effects.handoff.summary}`,
    });
  }

  if (!send) {
    const meta = {
      ai_run_id: lastRunId,
      quote_ids: ctx.effects.quoteIds,
      filter_problems: filtered.ok ? [] : filtered.problems,
      mode,
      prompt_version: SELLER_PROMPT_VERSION,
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
        meta: { ...meta, part: i + 1 },
      })),
    );
    if (!ctx.effects.handoff) {
      await notifyManager(db, {
        orgId: conv.org_id,
        propertyId: conv.property_id,
        conversationId,
        guestId: conv.guest_id,
        kind: "draft",
        managerPhone: settings.manager_phone,
        text: `Borrador para ${guestName}: "${replies.join(" ").slice(0, 300)}". Respondé 1 para mandarlo o revisalo en la bandeja.`,
      });
    }
    return {
      status: "drafted",
      messages: replies,
      handoff: Boolean(ctx.effects.handoff),
      mode,
    };
  }

  for (const body of replies) {
    if (!opts.skipDelay)
      await sleep(replyDelaySeconds(body, settings.reply_delay) * 1000);
    const r = await sendToConversation(db, {
      orgId: conv.org_id,
      conversationId,
      senderType: "ai",
      content: { type: "text", body },
    });
    if (!r.ok) return { status: "failed", reason: r.reason };
  }
  return {
    status: "sent",
    messages: replies,
    handoff: Boolean(ctx.effects.handoff),
    mode,
  };
}
