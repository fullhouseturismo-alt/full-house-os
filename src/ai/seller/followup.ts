// Texto de un seguimiento, escrito por la IA según la conversación. Antes de escribir se vuelve a
// mirar disponibilidad y precio: si lo cotizado ya no está, se ofrece lo más cercano. Nunca lleva
// link ni repite un precio viejo.
import type { SupabaseClient } from "@supabase/supabase-js";
import { callClaude, modelFor, type Transport } from "@/ai/client";
import {
  sellerStatePrompt,
  sellerStaticPrompt,
  type PropertyFacts,
} from "@/ai/prompts/seller";
import { createQuote, loadStayData, previewQuote } from "@/domain/booking/load";
import { addDays, nearestAlternatives } from "@/domain/booking/stay";
import type { BotSettings } from "@/domain/sales/bot-settings";
import type { FollowupStep } from "@/domain/sales/followups";
import { formatMoney } from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { calendarText } from "./calendar";
import {
  localDate,
  localNow,
  noteAfterReply,
  textOf,
  type MessageParam,
} from "./compose";
import { boldTotal, filterReply } from "./filter";
import { dayLabel, type KnownQuote } from "./tools";

type Db = SupabaseClient<Database>;

export type FollowupContext = {
  db: Db;
  orgId: string;
  propertyId: string;
  conversationId: string | null;
  guestId: string | null;
  opportunityId: string | null;
  currency: "ARS" | "USD";
  timezone: string;
  settings: BotSettings;
  now: Date;
  /** En las pruebas no guarda la cotización nueva. */
  sandbox?: boolean;
};

export type FreshOffer = {
  /** Lo que se le puede ofrecer hoy, en una línea para la IA. */
  text: string;
  total: string | null;
  quoteId: string | null;
};

/** Vuelve a mirar lo cotizado: sigue igual, cambió de precio o ya no está. null si la fecha pasó. */
export async function freshOffer(
  ctx: FollowupContext,
  last: KnownQuote | null,
): Promise<FreshOffer | null> {
  if (!last?.unitTypeId)
    return {
      text: "Todavía no se le cotizó nada: retomá la consulta sin dar precios.",
      total: null,
      quoteId: null,
    };
  const today = localDate(ctx.now, ctx.timezone);
  if (last.checkIn < today) return null;
  const stay = {
    propertyId: ctx.propertyId,
    adults: last.adults,
    children: last.children,
    childrenAges: last.childrenAges,
    today,
    now: ctx.now,
  };
  const quoteFor = async (
    unitTypeId: string,
    checkIn: string,
    checkOut: string,
  ) => {
    const req = { ...stay, unitTypeId, checkIn, checkOut };
    const p = await previewQuote(ctx.db, req);
    if (!p.ok || !p.verified) return null;
    if (ctx.sandbox) return { unit: p.unitType, total: p.totalCents, id: null };
    const q = await createQuote(ctx.db, {
      ...req,
      orgId: ctx.orgId,
      currency: ctx.currency,
      guestId: ctx.guestId,
      opportunityId: ctx.opportunityId,
      createdByType: "ai",
    });
    return q.ok
      ? { unit: q.unitType, total: q.totalCents, id: q.quoteId }
      : null;
  };
  const describe = (unit: string, from: string, to: string, total: string) =>
    `${unit}, del ${dayLabel(from)} al ${dayLabel(to)}, total ${total}`;

  const priceHeld =
    last.validUntil && Date.parse(last.validUntil) > ctx.now.getTime();
  if (priceHeld) {
    const p = await previewQuote(ctx.db, {
      ...stay,
      unitTypeId: last.unitTypeId,
      checkIn: last.checkIn,
      checkOut: last.checkOut,
    });
    if (p.ok && p.verified) {
      const total = formatMoney(last.totalCents, ctx.currency);
      return {
        text: `Lo que se le cotizó sigue libre y al mismo precio: ${describe(last.unitType, last.checkIn, last.checkOut, total)}.`,
        total,
        quoteId: last.id,
      };
    }
  }
  const again = await quoteFor(last.unitTypeId, last.checkIn, last.checkOut);
  if (again) {
    const total = formatMoney(again.total, ctx.currency);
    return {
      text: `Lo que se le cotizó sigue libre. Precio de hoy: ${describe(again.unit, last.checkIn, last.checkOut, total)}.${again.total !== last.totalCents ? " El precio cambió: usá solo este." : ""}`,
      total,
      quoteId: again.id,
    };
  }
  const data = await loadStayData(
    ctx.db,
    ctx.propertyId,
    addDays(last.checkIn, -14),
    addDays(last.checkOut, 14),
  );
  const alt = ctx.settings.offer_nearest
    ? nearestAlternatives(data, { ...last, ...stay }, today, 14)[0]
    : undefined;
  const option =
    alt?.options.find((o) => o.unitTypeId === last.unitTypeId) ??
    alt?.options[0];
  const q =
    alt && option
      ? await quoteFor(option.unitTypeId, alt.checkIn, alt.checkOut)
      : null;
  if (!alt || !q)
    return {
      text: "Lo que se le cotizó ya no está libre y no hay nada parecido cerca. Decíselo en una frase y preguntá si le sirve otra fecha.",
      total: null,
      quoteId: null,
    };
  const total = formatMoney(q.total, ctx.currency);
  return {
    text: `Lo que se le cotizó ya no está libre. Lo más cercano hoy: ${describe(q.unit, alt.checkIn, alt.checkOut, total)}. Decíselo así, sin rodeos.`,
    total,
    quoteId: q.id,
  };
}

const GOAL: Record<FollowupStep, string> = {
  first:
    "Es el primer seguimiento: retomá con una pregunta directa sobre lo que quedó pendiente, como lo haría alguien del hotel que se acordó de la charla ("La Arroyo sigue libre para el 26, ¿la querés?").",
  second:
    "Es el segundo y último seguimiento: preguntá con naturalidad si algo no le convenció ("¿Algo no te convenció? Si querés vemos otra fecha"). No digas que es el último mensaje.",
};

/** Escribe el seguimiento. null si no salió un texto que se pueda mandar. */
export async function composeFollowup(
  ctx: FollowupContext,
  input: {
    step: FollowupStep;
    facts: PropertyFacts;
    messages: MessageParam[];
    guest: string;
    offer: FreshOffer;
    hoursSinceGuest: number;
    transport?: Transport;
  },
): Promise<string | null> {
  const instruction = `La persona dejó de contestar y le escribís vos. ${GOAL[input.step]}
Disponibilidad y precio de ahora: ${input.offer.text}
Una o dos frases, 40 palabras como mucho. Una sola pregunta. Prohibido "¿Pudiste ver...?", "Te escribo por...", "Te cuento que..." y repetir la descripción de la unidad. Sin link, sin descuentos, sin apurar ni reprochar que no contestó. No uses otro precio que el de acá arriba. ${input.hoursSinceGuest < 5 ? "Sin saludo: la charla es de hace un rato." : "Podés saludar corto."} En el idioma en que te escribió. Contestá solo con el mensaje.`;
  const today = localDate(ctx.now, ctx.timezone);
  const messages: MessageParam[] = [
    ...input.messages,
    ...noteAfterReply(instruction),
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { message } = await callClaude(
      {
        db: ctx.db,
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        conversationId: ctx.conversationId,
        purpose: "seller_followup",
        transport: input.transport,
      },
      {
        model: modelFor("seller"),
        max_tokens: 2000,
        system: [
          {
            type: "text",
            text: sellerStaticPrompt(input.facts, ctx.settings),
            cache_control: { type: "ephemeral" },
          },
          {
            type: "text",
            text: sellerStatePrompt({
              now: localNow(ctx.now, ctx.timezone),
              timezone: ctx.timezone,
              calendar: calendarText(today),
              guest: input.guest,
              opportunity: "abierta, sin respuesta",
              quotes: [],
              reservation: null,
              referralHeadline: null,
            }),
          },
        ],
        messages,
        effort: "low",
      },
    );
    const text = textOf(message);
    const f = filterReply(text, {
      requiredLinks: [],
      maxWords: 50,
      maxEmojis: ctx.settings.tone.emojis ? 1 : 0,
      maxMessages: 1,
    });
    // Cualquier link sobra en un seguimiento.
    const clean = text && !/https?:\/\//.test(text);
    if (clean && (f.ok || (attempt > 0 && f.onlyLength)))
      return input.offer.total
        ? boldTotal(f.messages, [input.offer.total])[0]!
        : f.messages[0]!;
  }
  return null;
}
