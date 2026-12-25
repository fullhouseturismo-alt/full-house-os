// "Probar como huésped": corre un turno del vendedor con los datos reales del alojamiento pero sin
// guardar conversación, cotización, reserva ni aviso. La charla y lo cotizado viven en el
// navegador y vuelven en cada turno. Las pruebas automáticas usan este mismo camino.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Transport } from "@/ai/client";
import type { BotSettings } from "@/domain/sales/bot-settings";
import type { Database } from "@/lib/supabase/database.types";
import { calendarText } from "./calendar";
import {
  composeReply,
  localDate,
  localNow,
  quoteLine,
  type MessageParam,
} from "./compose";
import { usableFirstName } from "./names";
import { readFailure } from "./read-failure";
import { loadFacts } from "./reply";
import {
  emptyEffects,
  type KnownQuote,
  type SellerContext,
  type SellerEffects,
} from "./tools";

type Db = SupabaseClient<Database>;

export type SandboxTurn = {
  from: "guest" | "hotel";
  text: string;
  /** Imagen en base64 (solo en las pruebas automáticas). */
  image?: { mediaType: "image/png" | "image/jpeg"; data: string };
};

export type SandboxInput = {
  property: {
    id: string;
    org_id: string;
    name: string;
    city: string | null;
    timezone: string;
    currency: string;
    is_demo: boolean;
  };
  settings: BotSettings;
  turns: SandboxTurn[];
  known: KnownQuote[];
  /** Nombre que mostraría WhatsApp. */
  guestName?: string | null;
  /** Texto de una reserva vigente, para ver el modo estadía. */
  reservation?: string | null;
  /** Texto del anuncio del que vino, como lo manda Meta. */
  referral?: string | null;
  channel?: "whatsapp" | "webchat" | "instagram";
  now?: Date;
  purpose?: string;
  transport?: Transport;
};

export type SandboxOutput = {
  messages: string[];
  photos: { url: string; caption: string }[];
  handoff: SellerEffects["handoff"];
  /** Lo que ya se le cotizó, para mandarlo en el turno siguiente. */
  known: KnownQuote[];
  effects: SellerEffects;
  problems: string[];
  costMicros: number;
};

export function sandboxHistory(turns: SandboxTurn[]): MessageParam[] {
  const out: MessageParam[] = [];
  for (const t of turns) {
    const role = t.from === "guest" ? "user" : "assistant";
    const blocks = [
      ...(t.image
        ? [
            {
              type: "image" as const,
              source: {
                type: "base64" as const,
                media_type: t.image.mediaType,
                data: t.image.data,
              },
            },
          ]
        : []),
      ...(t.text ? [{ type: "text" as const, text: t.text }] : []),
    ];
    if (!blocks.length) continue;
    const prev = out.at(-1);
    if (prev?.role === role && Array.isArray(prev.content))
      prev.content.push(...blocks);
    else out.push({ role, content: blocks });
  }
  while (out[0] && out[0].role !== "user") out.shift();
  return out;
}

export async function runSandboxTurn(
  db: Db,
  input: SandboxInput,
): Promise<SandboxOutput> {
  const now = input.now ?? new Date();
  const { property, settings } = input;
  const tz = property.timezone || "America/Argentina/Buenos_Aires";
  const today = localDate(now, tz);
  const channel = input.channel ?? "whatsapp";
  const effects = emptyEffects();
  const known = input.known.map((k) => ({ ...k }));
  const ctx: SellerContext = {
    db,
    orgId: property.org_id,
    propertyId: property.id,
    propertyName: property.name,
    currency: property.currency === "USD" ? "USD" : "ARS",
    isDemo: property.is_demo,
    today,
    conversationId: "prueba",
    channel,
    guestId: null,
    opportunityId: null,
    settings,
    effects,
    now,
    timezone: tz,
    known,
    sandbox: true,
  };
  const facts = await loadFacts(db, property, channel, settings, today).catch(
    (err: unknown) => {
      effects.readFailed = readFailure(err);
      if (!effects.readFailed) throw err;
      return null;
    },
  );
  const name = usableFirstName(input.guestName);
  const guest = input.turns.filter((t) => t.from === "guest");
  const r = await composeReply({
    ctx,
    facts,
    messages: sandboxHistory(input.turns),
    state: {
      now: `${localNow(now, tz)} (hoy es ${today})`,
      timezone: tz,
      calendar: calendarText(today),
      guest: name
        ? `se llama ${name}, primera vez`
        : "sin nombre: no uses ninguno, primera vez",
      opportunity: known.length ? "Cotizada" : "Nueva",
      quotes: known.map((q) => quoteLine(q, ctx.currency, now, tz)),
      reservation: input.reservation ?? null,
      referralHeadline: input.referral ?? null,
    },
    guestText: guest.map((t) => t.text).join(" "),
    lastText: guest.at(-1)?.text ?? "",
    purpose: input.purpose ?? "seller_test",
    conversationId: null,
    transport: input.transport,
  });
  return {
    messages: r.replies,
    photos: effects.photos,
    handoff: effects.handoff,
    known: [...effects.quotes, ...known].slice(0, 5),
    effects,
    problems: r.problems,
    costMicros: r.costMicros,
  };
}
