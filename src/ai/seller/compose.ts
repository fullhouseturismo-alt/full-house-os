// El corazón de un turno del vendedor: con los datos del alojamiento, el historial y el estado,
// corre el bucle de herramientas (máximo 6 vueltas) y devuelve los mensajes listos para mandar.
// No sabe de dónde salió la conversación ni manda nada: lo usan la conversación real (reply.ts),
// "Probar como huésped" y las pruebas automáticas, así las tres se comportan igual.
import type Anthropic from "@anthropic-ai/sdk";
import { callClaude, modelFor, type Transport } from "@/ai/client";
import {
  sellerStatePrompt,
  sellerStaticPrompt,
  type ConversationState,
  type PropertyFacts,
} from "@/ai/prompts/seller";
import { pauseMessage } from "@/domain/sales/bot-settings";
import { localHour } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { lastImages } from "./capture";
import { boldTotal, filterReply, withQuoteNote } from "./filter";
import { failureText, guestLang } from "./read-failure";
import {
  dayLabel,
  peopleLabel,
  runSellerTool,
  SELLER_TOOLS,
  type KnownQuote,
  type SellerContext,
} from "./tools";

export type MessageParam = Anthropic.Beta.BetaMessageParam;

export const MAX_TOOL_ROUNDS = 6;
/** Si una herramienta tarda más que esto, sale un "ya te confirmo". */
export const SLOW_TOOL_MS = 6_000;

const FALLBACK = {
  es: "Dejame confirmarlo con el equipo y te escribo en un rato.",
  en: "Let me check that with the team and I'll write to you shortly.",
  pt: "Vou confirmar com a equipe e já te escrevo.",
};
export const SLOW_TEXT = {
  es: "Ya te confirmo.",
  en: "Checking that for you now.",
  pt: "Já te confirmo.",
};

export type Composed = {
  replies: string[];
  /** false: no pasó el filtro ni reintentando; no puede salir solo. */
  ok: boolean;
  problems: string[];
  runId: string | null;
  costMicros: number;
};

export type ComposeInput = {
  ctx: SellerContext;
  /** null si no se pudieron leer: sale el texto fijo de effects.readFailed. */
  facts: PropertyFacts | null;
  messages: MessageParam[];
  state: ConversationState;
  /** Todo lo que escribió el huésped, para reconocer el idioma. */
  guestText: string;
  /** Lo último que escribió, para el resumen si sigue una persona. */
  lastText: string;
  purpose: string;
  /** null en las pruebas: no hay conversación guardada. */
  conversationId: string | null;
  transport?: Transport;
  /** Avisa una sola vez si una herramienta está tardando. */
  onSlow?: () => Promise<void>;
};

const localHM = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));

/** Línea del estado para cada cotización que la persona ya recibió. */
export function quoteLine(
  q: KnownQuote,
  currency: "ARS" | "USD",
  now: Date,
  tz: string,
): string {
  const linkOn = q.linkExpiresAt && Date.parse(q.linkExpiresAt) > now.getTime();
  const expired = q.validUntil && Date.parse(q.validUntil) <= now.getTime();
  return [
    `quote_id ${q.id}: ${q.unitType}, ${dayLabel(q.checkIn)} al ${dayLabel(q.checkOut)}, ${peopleLabel(q)}`,
    `total ${formatMoney(q.totalCents, currency)}, seña ${formatMoney(q.depositCents, currency)}${q.normalCents ? " (precio de Booking ya igualado: es el que vale para esta estadía)" : ""}`,
    q.paid
      ? "SEÑA PAGA"
      : expired
        ? "precio vencido: hay que cotizar de nuevo"
        : `precio válido hasta el ${q.validUntil ? dayLabel(localDate(new Date(q.validUntil), tz)) : "(sin fecha)"}`,
    q.paid
      ? null
      : linkOn
        ? `link de seña activo hasta las ${localHM(q.linkExpiresAt!, tz)}, todavía sin pago registrado`
        : q.linkExpiresAt
          ? "el link de seña que se le mandó venció, sin pago registrado"
          : "sin link mandado",
  ]
    .filter(Boolean)
    .join("; ");
}

export function localDate(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function localNow(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
}

/**
 * Una indicación nuestra después de una respuesta del vendedor. La API solo acepta un mensaje de
 * sistema detrás de uno del huésped, así que lleva adelante una nota que no dice nada.
 */
export const noteAfterReply = (content: string): MessageParam[] => [
  { role: "user", content: "(sin mensaje nuevo de la persona)" },
  { role: "system", content },
];

export function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n\n")
    .trim();
}

export async function composeReply(input: ComposeInput): Promise<Composed> {
  const { ctx, facts, state } = input;
  const { effects, settings } = ctx;
  const messages = [...input.messages];
  ctx.images = lastImages(messages);
  ctx.transport = input.transport;
  const lang = guestLang(input.guestText);
  let runId: string | null = null;
  let costMicros = 0;
  let slowSent = false;

  const call = async (f: PropertyFacts, msgs: MessageParam[]) => {
    const r = await callClaude(
      {
        db: ctx.db,
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        conversationId: input.conversationId,
        purpose: input.purpose,
        transport: input.transport,
      },
      {
        model: modelFor("seller"),
        max_tokens: 4000,
        system: [
          {
            type: "text",
            text: sellerStaticPrompt(f, settings),
            cache_control: { type: "ephemeral" },
          },
          { type: "text", text: sellerStatePrompt(state) },
        ],
        messages: msgs,
        tools: SELLER_TOOLS,
        effort: "low",
      },
    );
    runId = r.runId;
    costMicros += r.costMicros;
    return r.message;
  };

  const runTool = async (name: string, args: unknown) => {
    const work = runSellerTool(ctx, name, args).finally(() => {
      costMicros += effects.captureMicros;
      effects.captureMicros = 0;
    });
    if (!input.onSlow || slowSent) return work;
    const timer = setTimeout(() => {
      slowSent = true;
      void input.onSlow?.().catch(() => undefined);
    }, SLOW_TOOL_MS);
    return work.finally(() => clearTimeout(timer));
  };

  let final: Anthropic.Beta.BetaMessage | null = null;
  for (let round = 0; facts && round < MAX_TOOL_ROUNDS; round++) {
    // En la última vuelta se le pide que conteste ya, para no perder una cotización hecha.
    const message = await call(
      facts,
      round === MAX_TOOL_ROUNDS - 1
        ? [
            ...messages,
            {
              role: "system",
              content:
                "Es tu última vuelta: respondé ahora a la persona con lo que ya tenés, sin usar más herramientas.",
            },
          ]
        : messages,
    );
    if (message.stop_reason === "refusal") {
      effects.handoff = {
        reason: "El modelo no pudo responder",
        urgency: "normal",
        summary: "La respuesta automática se cortó; revisar la conversación.",
      };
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
      const { result, isError } = await runTool(t.name, t.input);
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

  // No se pudo leer un precio o un dato: texto fijo y sigue una persona.
  if (effects.readFailed) {
    effects.handoff = {
      reason: "Falló la lectura de un dato",
      urgency: "alta",
      summary: `${effects.readFailed === "price" ? "No se pudo leer el precio o la disponibilidad" : "No se pudo leer un dato del alojamiento o de su reserva"}. Le dijimos que se lo confirmamos en unos minutos. Preguntó: "${input.lastText.slice(0, 200)}"`,
    };
    return {
      replies: [failureText(effects.readFailed, input.guestText)],
      ok: true,
      problems: [],
      runId,
      costMicros,
    };
  }

  const limits = () => ({
    requiredLinks: effects.paymentLinks,
    maxWords: settings.max_words,
    maxEmojis: settings.tone.emojis ? 1 : 0,
    maxMessages: settings.brief ? 1 : undefined,
  });
  let text = final ? textOf(final) : "";
  let filtered = filterReply(text, limits());
  if (final && facts && (!filtered.ok || !text)) {
    const problems = filtered.ok ? ["quedó vacía"] : filtered.problems;
    const retry = await call(facts, [
      ...messages,
      {
        role: "assistant",
        content: final.content.length
          ? (final.content as Anthropic.Beta.BetaContentBlockParam[])
          : [{ type: "text", text: "(vacío)" }],
      },
      ...noteAfterReply(
        `Tu respuesta no se puede mandar así (${problems.join("; ")}). Reescribila completa cumpliendo CÓMO ESCRIBÍS, sin usar herramientas y sin mencionar esta corrección. Si cotizaste, dejá el total y la pregunta de cierre.`,
      ),
    ]).catch(() => null);
    if (retry && textOf(retry)) {
      text = textOf(retry);
      filtered = filterReply(text, limits());
    }
  }

  const p = effects.handoff
    ? pauseMessage(settings.pause, {
        hour: localHour(ctx.now, ctx.timezone),
        monthDay: ctx.today.slice(5),
      })
    : "";
  if (!text) {
    // Se le promete una respuesta: tiene que enterarse una persona.
    effects.handoff ??= {
      reason: "El asistente no supo qué contestar",
      urgency: "normal",
      summary: `Quedó sin respuesta: "${input.lastText.slice(0, 200)}"`,
    };
    return {
      replies: [p || FALLBACK[lang]],
      ok: true,
      problems: [],
      runId,
      costMicros,
    };
  }

  let replies = filtered.messages;
  if (ctx.channel === "whatsapp")
    replies = boldTotal(
      replies,
      effects.quotes.map((q) => formatMoney(q.totalCents, ctx.currency)),
    );
  if (effects.quotes.length)
    replies = withQuoteNote(replies, settings.after_quote_note);
  if (p)
    replies = [...replies.slice(0, 1), [...replies.slice(1), p].join("\n")];
  return {
    replies,
    // Pasarse un poco del largo no justifica dejar a la persona sin respuesta.
    ok: filtered.ok || filtered.onlyLength,
    problems: filtered.ok ? [] : filtered.problems,
    runId,
    costMicros,
  };
}
