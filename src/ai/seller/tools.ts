// Herramientas del vendedor IA (docs/AGENTE-VENDEDOR.md). Cada una valida la entrada con zod,
// trabaja solo sobre el alojamiento y el huésped de esta conversación, y devuelve JSON chico.
// Lo que una herramienta decide para el resto del turno (derivar, cotización enviada) queda en
// `effects`, que lee quien corre el turno.
import * as Sentry from "@sentry/nextjs";
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { combineUnits } from "@/domain/booking/combine";
import {
  createQuote,
  loadStayData,
  simulateQuote,
  type QuoteInput,
} from "@/domain/booking/load";
import { quoteStay } from "@/domain/booking/quote";
import {
  addDays,
  evaluateStay,
  nearestAlternatives,
  nightsBetween,
  type StayOption,
  type StayRequest,
} from "@/domain/booking/stay";
import type { Transport } from "@/ai/client";
import type { ImageBlock } from "@/ai/seller/capture";
import { matchBookingPrice } from "@/ai/seller/match-price";
import { recordUnknownQuestion } from "@/ai/learning/unknown-questions";
import { readFailure, type ReadFailure } from "@/ai/seller/read-failure";
import { enqueueConversions } from "@/domain/conversions/enqueue";
import { track } from "@/domain/events/track";
import { HOLD_MINUTES, holdForQuote } from "@/domain/pms/hold";
import { stageChange } from "@/domain/sales/stage";
import type { BotSettings } from "@/domain/sales/bot-settings";
import {
  appUrl,
  createDepositLink,
  depositPageUrl,
} from "@/integrations/mercadopago/checkout";
import { MercadoPagoError } from "@/integrations/mercadopago/types";
import { notifyManager } from "@/integrations/notify-manager";
import { LOST_REASONS, PAYMENT_PRICE_METHODS } from "@/lib/labels";
import { localToUtc } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { strictReads } from "@/lib/supabase/strict-reads";

const WEEKDAYS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];

/** "domingo 21/02/2027": el día de la semana sale del calendario, no del modelo. */
export function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${WEEKDAYS[wd]} ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}/${y}`;
}

const stayLabel = (checkIn: string, checkOut: string) =>
  `del ${dayLabel(checkIn)} al ${dayLabel(checkOut)}`;
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export type SellerContext = {
  db: Db;
  orgId: string;
  propertyId: string;
  propertyName: string;
  currency: "ARS" | "USD";
  isDemo: boolean;
  today: string; // YYYY-MM-DD en la hora del alojamiento
  conversationId: string;
  channel: string;
  guestId: string | null;
  opportunityId: string | null;
  settings: BotSettings;
  effects: SellerEffects;
  now: Date;
  timezone: string;
  /** Cotizaciones que la persona ya recibió en esta conversación, de la más nueva a la más vieja. */
  known: KnownQuote[];
  /** "Probar como huésped" y pruebas: usa los datos reales pero no guarda ni reserva nada. */
  sandbox?: boolean;
  /** Imágenes del último mensaje de la persona que traía alguna (lastImages). Las pone compose.ts. */
  images?: ImageBlock[] | null;
  /** Reemplaza a la API en las pruebas, también para leer la captura. */
  transport?: Transport;
};

/** Una cotización ya mandada, con el estado de su link de seña. */
export type KnownQuote = {
  id: string;
  unitTypeId: string | null;
  unitType: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  childrenAges: number[];
  totalCents: number;
  depositCents: number;
  validUntil: string | null;
  linkExpiresAt: string | null;
  paid: boolean;
  ratePlanId?: string | null;
  /** Precio antes de igualar el de Booking. Sin valor: es el precio normal. */
  normalCents?: number | null;
};

export type SellerEffects = {
  handoff: {
    reason: string;
    urgency: "normal" | "alta";
    summary: string;
  } | null;
  quoteIds: string[];
  /** Lo cotizado en este turno, para avisar y registrar cuando el mensaje sale. */
  quotes: KnownQuote[];
  /** En este turno una herramienta mostró que lo pedido no se puede. */
  unavailable: boolean;
  photos: { url: string; caption: string }[];
  paymentLinks: string[];
  /** Cotizaciones a las que este turno les armó el link. */
  linkedQuoteIds: string[];
  toolsUsed: string[];
  /** Hubo una herramienta que dijo que algo no se puede confirmar. */
  needsConfirmation: boolean;
  /** Hora que acordó con la persona para volver a escribirle. */
  followupAt: Date | null;
  /** Falló la lectura de un precio o un dato: se corta el turno y sigue una persona. */
  readFailed: ReadFailure | null;
  /** Lo que se resolvió con la captura de Booking: una sola vez por turno. */
  priceMatch: Record<string, Json | undefined> | null;
  /** Filas de price_matches de este turno, para borrarlas si el mensaje no sale. */
  priceMatchIds: string[];
  /** Costo de leer la captura, para sumarlo al del turno. */
  captureMicros: number;
};

export function emptyEffects(): SellerEffects {
  return {
    handoff: null,
    quoteIds: [],
    quotes: [],
    unavailable: false,
    photos: [],
    paymentLinks: [],
    linkedQuoteIds: [],
    toolsUsed: [],
    needsConfirmation: false,
    followupAt: null,
    readFailed: null,
    priceMatch: null,
    priceMatchIds: [],
    captureMicros: 0,
  };
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha en formato AAAA-MM-DD");
const Stay = z
  .object({
    check_in: isoDate,
    check_out: isoDate,
    adults: z.number().int().min(1).max(30),
    children: z.number().int().min(0).max(20).default(0),
    children_ages: z.array(z.number().int().min(0).max(17)).max(20).optional(),
  })
  .refine(
    (s) => s.check_out > s.check_in,
    "La salida tiene que ser después de la llegada",
  )
  .refine(
    (s) => nightsBetween(s.check_in, s.check_out) <= 30,
    "Máximo 30 noches",
  );

function stayRequest(s: z.infer<typeof Stay>): StayRequest {
  return {
    checkIn: s.check_in,
    checkOut: s.check_out,
    adults: s.adults,
    children: s.children,
    childrenAges: s.children_ages,
  };
}

const REASON_TEXT: Record<string, string> = {
  sold_out: "sin lugar esas noches",
  capacity: "no entran esa cantidad de personas",
  min_nights: "estadía mínima",
  max_nights: "supera el máximo de noches",
  min_advance: "hay que reservar con más anticipación",
  max_advance: "todavía no se toman reservas para esas fechas",
  closed: "cerrado esas fechas",
  closed_to_arrival: "no se puede llegar ese día",
  closed_to_departure: "no se puede salir ese día",
  no_rate: "sin tarifa cargada para esas fechas",
};

const stayProps = {
  check_in: { type: "string", description: "Llegada, AAAA-MM-DD" },
  check_out: { type: "string", description: "Salida, AAAA-MM-DD" },
  adults: { type: "integer", minimum: 1 },
  children: { type: "integer", minimum: 0 },
  children_ages: {
    type: "array",
    items: { type: "integer" },
    description: "Edades de los chicos, si las sabés",
  },
} as const;

/** Definiciones que ve Claude. El orden es fijo para no romper la caché. */
export const SELLER_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "check_availability",
    description:
      "Disponibilidad real por tipo de unidad para una estadía. Devuelve qué se puede vender, si está verificado y por qué no cuando no se puede. Si el grupo no entra en una sola unidad, devuelve la combinación de unidades con su total.",
    input_schema: {
      type: "object",
      properties: stayProps,
      required: ["check_in", "check_out", "adults"],
      additionalProperties: false,
    },
  },
  {
    name: "nearest_alternatives",
    description:
      "Fechas con lugar más cercanas a las pedidas, con la misma cantidad de noches (o con la estadía mínima, si el problema es ese). Usala siempre que no haya lugar.",
    input_schema: {
      type: "object",
      properties: {
        ...stayProps,
        window_days: { type: "integer", minimum: 1, maximum: 30 },
      },
      required: ["check_in", "check_out", "adults"],
      additionalProperties: false,
    },
  },
  {
    name: "build_quote",
    description:
      "Cotiza una estadía en un tipo de unidad: total, seña, qué incluye y hasta cuándo vale el precio. Si viajan chicos necesita sus edades. No reserva ni guarda la fecha.",
    input_schema: {
      type: "object",
      properties: {
        unit_type_id: { type: "string" },
        ...stayProps,
        rate_plan_id: { type: "string" },
      },
      required: ["unit_type_id", "check_in", "check_out", "adults"],
      additionalProperties: false,
    },
  },
  {
    name: "create_payment_link",
    description:
      "Link para pagar la seña de una cotización que la persona YA recibió en un mensaje anterior y aceptó (dale, sí, cómo reservo, pasame el link). Guarda la unidad 15 minutos. También sirve para renovar un link vencido: vuelve a mirar si hay lugar. No se puede usar en el mismo turno en que cotizás.",
    input_schema: {
      type: "object",
      properties: { quote_id: { type: "string" } },
      required: ["quote_id"],
      additionalProperties: false,
    },
  },
  {
    name: "send_photos",
    description:
      "Manda fotos de un tipo de unidad junto con tu respuesta. Usala si la persona pide ver fotos.",
    input_schema: {
      type: "object",
      properties: { unit_type_id: { type: "string" } },
      required: ["unit_type_id"],
      additionalProperties: false,
    },
  },
  {
    name: "note_for_team",
    description:
      "Le deja un pedido anotado al equipo sin pausarte: ingreso temprano, salida tardía, avisar si se libera una fecha, que lo llamen por teléfono (o una llamada perdida), u otro pedido para la estadía. No confirma nada.",
    input_schema: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: [
            "early_check_in",
            "late_check_out",
            "waitlist",
            "call",
            "other",
          ],
        },
        text: {
          type: "string",
          description: "Qué pidió, con fechas y cantidad de personas",
        },
      },
      required: ["kind", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "agree_followup",
    description:
      "Programa cuándo le volvés a escribir. Usala solo cuando la persona ya dijo que sí al momento que le propusiste (dale, escribime mañana a la tarde).",
    input_schema: {
      type: "object",
      properties: {
        date: { type: "string", description: "Día, AAAA-MM-DD" },
        hour: {
          type: "integer",
          minimum: 0,
          maximum: 23,
          description: "Hora del hotel: mañana 10, tarde 18, noche 20",
        },
      },
      required: ["date", "hour"],
      additionalProperties: false,
    },
  },
  {
    name: "get_sales_levers",
    description:
      "Lo que el alojamiento ofrece para sumar valor sin bajar el precio: paquetes, bonus, escasez real, reductores de riesgo. Usala cuando el precio, una duda, una comparación o la fecha frenan la venta.",
    input_schema: {
      type: "object",
      properties: {
        reason: {
          type: "string",
          enum: ["price", "doubt", "comparison", "date"],
        },
      },
      required: ["reason"],
      additionalProperties: false,
    },
  },
  {
    name: "update_guest_profile",
    description:
      "Guarda datos que la persona contó: nombre, email, ciudad, ocasión del viaje, edades de los chicos, mascota, preferencias.",
    input_schema: {
      type: "object",
      properties: {
        first_name: { type: "string" },
        last_name: { type: "string" },
        email: { type: "string" },
        city: { type: "string" },
        occasion: {
          type: "string",
          description:
            "Motivo del viaje: aniversario, cumpleaños, vacaciones con chicos...",
        },
        children_ages: { type: "array", items: { type: "integer" } },
        has_pets: { type: "boolean" },
        preferences: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "set_opportunity_stage",
    description:
      "Mueve la consulta en el pipeline: qualified cuando ya hay fechas y personas, lost con motivo cuando la persona dice que no.",
    input_schema: {
      type: "object",
      properties: {
        stage: { type: "string", enum: ["qualified", "quoted", "lost"] },
        lost_reason: { type: "string" },
      },
      required: ["stage"],
      additionalProperties: false,
    },
  },
  {
    name: "handoff_to_human",
    description:
      "Pasa la conversación a una persona del equipo y te pausa en esta conversación. Urgencia alta: alguien alojado con un problema, un reclamo fuerte, salud o seguridad. Lo demás es normal.",
    input_schema: {
      type: "object",
      properties: {
        reason: { type: "string" },
        urgency: { type: "string", enum: ["normal", "alta"] },
        summary: {
          type: "string",
          description: "Dos líneas para el equipo: quién es y qué necesita",
        },
      },
      required: ["reason", "urgency", "summary"],
      additionalProperties: false,
    },
  },
  {
    name: "log_objection",
    description:
      "Registra una objeción de la persona (precio, fecha, política, distancia, comparación u otra).",
    input_schema: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: [
            "precio",
            "fecha",
            "politica",
            "distancia",
            "comparacion",
            "otro",
          ],
        },
        text: { type: "string" },
      },
      required: ["type", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "bank_transfer_info",
    description:
      "Alias y titular para pagar la seña por transferencia. El pago queda para que lo verifique una persona.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "record_consent",
    description:
      "Guarda que la persona aceptó, de forma explícita en esta conversación, recibir novedades por email o por WhatsApp.",
    input_schema: {
      type: "object",
      properties: {
        channel: { type: "string", enum: ["email", "whatsapp"] },
        text: {
          type: "string",
          description: "Lo que aceptó, con sus palabras",
        },
      },
      required: ["channel", "text"],
      additionalProperties: false,
    },
  },
  {
    name: "get_stay_info",
    description:
      "Datos de la reserva de esta persona (fechas, unidad, saldo). Solo de su propia reserva.",
    input_schema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "log_unknown_question",
    description:
      "Anota una pregunta sobre el alojamiento o la zona que no podés responder con tus herramientas ni con DATOS DEL ALOJAMIENTO, para que el equipo cargue la respuesta.",
    input_schema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "La pregunta, corta y sin datos personales",
        },
        topic: {
          type: "string",
          description:
            "Tema en una palabra: servicios, llegada, zona, comida, mascotas, chicos, pagos, otro",
        },
      },
      required: ["question"],
      additionalProperties: false,
    },
  },
  {
    name: "match_booking_price",
    description:
      "Revisa la captura de Booking que mandó la persona contra una cotización tuya y decide si se iguala el precio. Usala cuando dice que en Booking está más barato y ya mandó la captura. Si no la mandó, te lo dice.",
    input_schema: {
      type: "object",
      properties: {
        quote_id: {
          type: "string",
          description: "La cotización tuya de esa misma estadía",
        },
      },
      required: ["quote_id"],
      additionalProperties: false,
    },
  },
];

type ToolResult = Record<string, Json | undefined>;
type Handler = (ctx: SellerContext, input: unknown) => Promise<ToolResult>;

const money = (ctx: SellerContext, cents: number) =>
  formatMoney(cents, ctx.currency);

/** Hotel que no recibe chicos: con una edad por debajo de la mínima no se cotiza. */
function underAge(
  ctx: SellerContext,
  s: z.infer<typeof Stay>,
): ToolResult | null {
  const min = ctx.settings.hotel.min_guest_age;
  if (!min || !s.children) return null;
  if (s.children_ages?.length !== s.children)
    return {
      error: `El alojamiento recibe huéspedes desde los ${min} años. Preguntá las edades de los chicos antes de seguir.`,
    };
  if (s.children_ages.every((a) => a >= min)) return null;
  ctx.effects.unavailable = true;
  return {
    error: `El alojamiento recibe huéspedes desde los ${min} años: esta vez no se puede. Decilo con calidez, sin cotizar ni ofrecer otras fechas.`,
  };
}

export const methodLabel = (m: string) =>
  m === "mercadopago"
    ? PAYMENT_PRICE_METHODS.mercadopago
    : (PAYMENT_PRICE_METHODS[
        m as keyof typeof PAYMENT_PRICE_METHODS
      ]?.toLowerCase() ?? m);

const PAST_DATE =
  "Esa fecha de llegada ya pasó. Decilo con amabilidad y preguntá la correcta.";

const NOTE_TITLE = {
  early_check_in: "Pide ingreso temprano",
  late_check_out: "Pide salida tardía",
  waitlist: "Avisar si se libera un lugar",
  call: "Quiere hablar por teléfono",
  other: "Pedido de un huésped",
} as const;

const localDay = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
const localHour = (d: Date, tz: string) =>
  new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);

export function peopleLabel(p: {
  adults: number;
  children: number;
  children_ages?: number[];
  childrenAges?: number[];
}): string {
  const ages = p.children_ages ?? p.childrenAges ?? [];
  const kids = p.children
    ? ` y ${p.children} ${p.children === 1 ? "menor" : "menores"}${ages.length ? ` (${ages.join(", ")} años)` : ""}`
    : "";
  return `${p.adults} ${p.adults === 1 ? "adulto" : "adultos"}${kids}`;
}

const hasPauseText = (ctx: SellerContext) =>
  Boolean(ctx.settings.pause.message || ctx.settings.pause.alt_message);

/** Frena por una regla del hotel: no depende de que el modelo se acuerde. */
function autoHandoff(ctx: SellerContext, reason: string, summary: string) {
  ctx.effects.handoff ??= { reason, urgency: "normal", summary };
}

/** Grupos y estadías que el hotel prefiere cotizar a mano. */
function overLimit(
  ctx: SellerContext,
  s: z.infer<typeof Stay>,
): ToolResult | null {
  const people = s.adults + s.children;
  const nights = nightsBetween(s.check_in, s.check_out);
  const max = ctx.settings.auto_pause.max_nights;
  const why =
    people > ctx.settings.max_group
      ? `Grupo de ${people} personas`
      : max && nights > max
        ? `Estadía de ${nights} noches`
        : null;
  if (!why) return null;
  autoHandoff(
    ctx,
    why,
    `${why}: ${stayLabel(s.check_in, s.check_out)}, ${peopleLabel(s)}. Falta cotizarle.`,
  );
  return {
    handed_off: true,
    note: `${why}: esto lo cotiza una persona del equipo y ya está avisada. No des precio ni confirmes lugar.${hasPauseText(ctx) ? "" : " Decile en una línea que en un rato le escriben."}`,
  };
}

/** Hay lugar, pero el hotel no cargó el precio de esas noches. No es "no hay lugar": lo ve una persona. */
function missingRate(
  ctx: SellerContext,
  options: StayOption[],
  s: z.infer<typeof Stay>,
): ToolResult | null {
  if (
    options.some((o) => o.ok) ||
    !options.some((o) => o.reason === "no_rate" && o.unitsFree > 0)
  )
    return null;
  autoHandoff(
    ctx,
    "Falta cargar la tarifa",
    `Pide ${stayLabel(s.check_in, s.check_out)}, ${peopleLabel(s)}. Hay lugar, pero esas noches no tienen tarifa cargada. Falta cotizarle.`,
  );
  return {
    handed_off: true,
    note: `Hay lugar, pero falta el precio de esas noches: lo confirma una persona del equipo y ya está avisada. No digas que no hay lugar, no des precio ni ofrezcas otras fechas.${hasPauseText(ctx) ? "" : " Decile en una línea que le confirmás el precio y le escribís."}`,
  };
}

/** Combinación de unidades para un grupo que no entra en una sola, con el total ya sumado. */
function combination(
  ctx: SellerContext,
  data: Awaited<ReturnType<typeof loadStayData>>,
  s: z.infer<typeof Stay>,
): Record<string, Json> | null {
  const biggest = Math.max(0, ...data.unitTypes.map((u) => u.maxOccupancy));
  if (s.adults + s.children <= biggest) return null;
  const units = combineUnits(data, stayRequest(s), { today: ctx.today });
  if (!units) return null;
  let total = 0;
  let deposit = 0;
  for (const u of units) {
    const q = quoteStay(data, {
      checkIn: s.check_in,
      checkOut: s.check_out,
      adults: u.adults,
      children: u.childrenAges.length,
      childrenAges: u.childrenAges,
      unitTypeId: u.unitTypeId,
      today: ctx.today,
      now: ctx.now,
    });
    if (!q.ok) return null;
    total += q.totalCents;
    deposit += q.depositCents;
  }
  return {
    units: units.map(
      (u) =>
        `${u.name} para ${peopleLabel({ adults: u.adults, children: u.childrenAges.length })}`,
    ),
    total: money(ctx, total),
    deposit: money(ctx, deposit),
    note: "Ofrecé la combinación con el total de todas juntas y preguntá si le sirve. Cuando diga que sí, usá handoff_to_human: varias unidades juntas las cierra una persona del equipo. Si una parte del grupo ya está segura y la otra no, cotizá con build_quote solo esa unidad para que la deje señada.",
  };
}

type LinkOutcome =
  { url: string; expiresAt: string; simulated: boolean } | { error: string };

function simulateLink(ctx: SellerContext, k: KnownQuote): LinkOutcome {
  const active =
    k.linkExpiresAt && Date.parse(k.linkExpiresAt) > ctx.now.getTime();
  k.linkExpiresAt = active
    ? k.linkExpiresAt
    : new Date(ctx.now.getTime() + HOLD_MINUTES * 60_000).toISOString();
  for (const other of ctx.known) if (other !== k) other.linkExpiresAt = null;
  return {
    url: `${appUrl()}/r/pago/prueba`,
    expiresAt: k.linkExpiresAt!,
    simulated: true,
  };
}

/** Guarda la unidad 15 minutos y arma el link. Si había otro link en la charla, lo anula. */
async function liveLink(
  ctx: SellerContext,
  k: KnownQuote,
): Promise<LinkOutcome> {
  const others = ctx.known.filter(
    (o) => o.id !== k.id && o.linkExpiresAt && !o.paid,
  );
  const active = others.find(
    (o) => Date.parse(o.linkExpiresAt!) > ctx.now.getTime(),
  );
  const held = await holdForQuote(ctx.db, k.id, active?.id);
  if (!held.ok) {
    if (held.error === "sin_lugar") {
      ctx.effects.unavailable = true;
      return {
        error:
          "Ese lugar se ocupó recién: no hay link. Decíselo en una frase y ofrecé la alternativa más cercana (nearest_alternatives).",
      };
    }
    return {
      error:
        held.error === "demasiados_intentos"
          ? "Ya se le mandaron varios links y ninguno se pagó: usá handoff_to_human para que alguien lo ayude con el pago."
          : "Esa cotización ya no sirve: cotizá de nuevo con build_quote y preguntá si se la reservás.",
    };
  }
  if (others.length) {
    const { error } = await ctx.db
      .from("quotes")
      .update({ payment_link: null, payment_link_expires_at: null })
      .in(
        "id",
        others.map((o) => o.id),
      )
      .eq("status", "sent");
    if (error) throw new Error(`anular el link anterior: ${error.message}`);
  }
  try {
    const link = await createDepositLink(ctx.db, k.id);
    if (!link) return { error: "La cotización venció: cotizá de nuevo" };
    return {
      url: depositPageUrl(k.id),
      expiresAt: link.expiresAt,
      simulated: link.simulated,
    };
  } catch (err) {
    if (!(err instanceof MercadoPagoError)) throw err;
    Sentry.captureException(err, { tags: { area: "vendedor" } });
    return {
      error:
        "No se pudo armar el link de pago. Decí que se lo pasan en unos minutos y usá handoff_to_human con urgencia alta.",
    };
  }
}

const MAX_PHOTOS = 3;

async function addPhotos(ctx: SellerContext, typeId: string): Promise<number> {
  const { data } = await strictReads(ctx.db)
    .from("unit_types")
    .select("name, photos")
    .eq("id", typeId)
    .eq("property_id", ctx.propertyId)
    .maybeSingle();
  const paths = z.array(z.string()).catch([]).parse(data?.photos);
  const fresh = paths
    .slice(0, MAX_PHOTOS)
    .map((p) => ({
      url: `${appUrl()}/r/foto/${p.split("/").map(encodeURIComponent).join("/")}`,
      caption: data!.name,
    }))
    .filter((p) => !ctx.effects.photos.some((x) => x.url === p.url));
  ctx.effects.photos.push(...fresh);
  return paths.length;
}

/**
 * Lo cotizado ya le llegó a la persona (o quedó en borrador): recién ahí cuenta como cotización
 * enviada, para los números y para la pauta.
 */
export async function registerQuotesSent(ctx: SellerContext): Promise<void> {
  if (ctx.sandbox) return;
  for (const q of ctx.effects.quotes) {
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "quote_sent",
      dedupKey: `quote:${q.id}`,
      source: "system",
      channel: ctx.channel,
      valueCents: q.totalCents,
      currency: ctx.currency,
      properties: { quote_id: q.id, by: "ai" },
    });
    await enqueueConversions(ctx.db, {
      event: "quote_sent",
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      sourceId: q.id,
      quoteId: q.id,
      opportunityId: ctx.opportunityId,
      guestId: ctx.guestId,
      valueCents: q.totalCents,
      currency: ctx.currency,
    });
  }
}

const handlers: Record<string, Handler> = {
  async check_availability(ctx, input) {
    const s = Stay.parse(input);
    if (s.check_in < ctx.today) return { error: PAST_DATE };
    const young = underAge(ctx, s);
    if (young) return young;
    const limit = overLimit(ctx, s);
    if (limit) return limit;
    const data = await loadStayData(
      ctx.db,
      ctx.propertyId,
      s.check_in,
      s.check_out,
    );
    const options = evaluateStay(data, stayRequest(s), { today: ctx.today });
    if (options.some((o) => o.ok && !o.verified))
      ctx.effects.needsConfirmation = true;
    const unpriced = missingRate(ctx, options, s);
    if (unpriced) return unpriced;
    const free = options.filter((o) => o.ok).map((o) => o.name);
    const combined = free.length ? null : combination(ctx, data, s);
    if (!free.length && !combined) {
      ctx.effects.unavailable = true;
      if (ctx.settings.auto_pause.no_availability)
        autoHandoff(
          ctx,
          "Sin disponibilidad para lo que pide",
          `Pide ${stayLabel(s.check_in, s.check_out)}, ${peopleLabel(s)}, y no hay lugar.`,
        );
    }
    return {
      ...(combined ? { combination: combined } : {}),
      stay: stayLabel(s.check_in, s.check_out),
      nights: nightsBetween(s.check_in, s.check_out),
      available_now: free.length
        ? `Con lugar en estas fechas: ${free.join(", ")}`
        : combined
          ? "No entran en una sola unidad, pero sí en la combinación"
          : "Ninguna unidad con lugar en estas fechas",
      options: options.map((o) => ({
        unit_type_id: o.unitTypeId,
        name: o.name,
        available: o.ok,
        units_free: o.ok ? o.unitsFree : 0,
        verified: o.verified,
        reason: o.reason ? REASON_TEXT[o.reason] : undefined,
        min_nights: o.minNights,
      })),
    };
  },

  async nearest_alternatives(ctx, input) {
    const s = Stay.and(
      z.object({ window_days: z.number().int().min(1).max(30).default(14) }),
    ).parse(input);
    const from =
      addDays(s.check_in, -s.window_days) < ctx.today
        ? ctx.today
        : addDays(s.check_in, -s.window_days);
    const to = addDays(s.check_out, s.window_days);
    const data = await loadStayData(ctx.db, ctx.propertyId, from, to);
    const asked = evaluateStay(data, stayRequest(s), { today: ctx.today });
    const unpriced = missingRate(ctx, asked, s);
    if (unpriced) return unpriced;
    ctx.effects.unavailable = true;
    // Si el problema es la estadía mínima, correr la fecha no alcanza: se busca con esas noches.
    const minNights = asked.every((o) => !o.ok)
      ? Math.min(
          ...asked
            .filter((o) => o.reason === "min_nights" && o.minNights)
            .map((o) => o.minNights!),
        )
      : Infinity;
    const nights = nightsBetween(s.check_in, s.check_out);
    const longer = Number.isFinite(minNights) && minNights > nights;
    const req = {
      ...stayRequest(s),
      checkOut: longer ? addDays(s.check_in, minNights) : s.check_out,
    };
    const sameStart = longer
      ? evaluateStay(data, req, { today: ctx.today }).filter((o) => o.ok)
      : [];
    const alts = [
      ...(sameStart.length
        ? [{ checkIn: req.checkIn, checkOut: req.checkOut, options: sameStart }]
        : []),
      ...nearestAlternatives(data, req, ctx.today, s.window_days),
    ].slice(0, 3);
    return {
      ...(longer
        ? {
            note: `Para esas fechas la estadía mínima es de ${minNights} noches.`,
          }
        : {}),
      ...(alts.length
        ? {}
        : {
            note: "No hay nada cerca de esas fechas. Ofrecé avisarle si se libera un lugar y anotalo con note_for_team (waitlist).",
          }),
      alternatives: alts.map((a) => ({
        check_in: a.checkIn,
        check_out: a.checkOut,
        stay: stayLabel(a.checkIn, a.checkOut),
        unit_types: a.options.map((o) => ({
          unit_type_id: o.unitTypeId,
          name: o.name,
          verified: o.verified,
        })),
      })),
    };
  },

  async build_quote(ctx, input) {
    const s = Stay.and(
      z.object({ unit_type_id: z.uuid(), rate_plan_id: z.uuid().optional() }),
    ).parse(input);
    if (s.check_in < ctx.today) return { error: PAST_DATE };
    const young = underAge(ctx, s);
    if (young) return young;
    if (s.children > 0 && s.children_ages?.length !== s.children)
      return {
        error:
          "Faltan las edades de los chicos: preguntalas antes de cotizar, el precio y la política dependen de eso.",
      };
    const limit = overLimit(ctx, s);
    if (limit) return limit;
    const quoteInput: QuoteInput = {
      ...stayRequest(s),
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      currency: ctx.currency,
      unitTypeId: s.unit_type_id,
      ratePlanId: s.rate_plan_id,
      guestId: ctx.guestId,
      opportunityId: ctx.opportunityId,
      createdByType: "ai",
      today: ctx.today,
      now: ctx.now,
    };
    const q = ctx.sandbox
      ? await simulateQuote(ctx.db, quoteInput)
      : await createQuote(ctx.db, quoteInput);
    if (!q.ok) {
      if (q.reason === "unavailable") ctx.effects.unavailable = true;
      return {
        error:
          q.reason === "unavailable"
            ? `No disponible: ${REASON_TEXT[q.detail ?? ""] ?? q.detail}`
            : q.reason === "no_rate"
              ? "Esa unidad no tiene tarifa cargada para esas fechas. No digas que no hay lugar: cotizá otra unidad que le sirva o seguí la regla 10."
              : "No se pudo cotizar",
      };
    }
    if (!q.verified) {
      ctx.effects.needsConfirmation = true;
      return {
        needs_confirmation: true,
        note: "La disponibilidad no está verificada: no confirmes lugar ni mandes link. Decí que lo confirmás y derivá.",
      };
    }
    ctx.effects.quoteIds.push(q.quoteId);
    ctx.effects.quotes.push({
      id: q.quoteId,
      unitTypeId: s.unit_type_id,
      unitType: q.unitType,
      checkIn: s.check_in,
      checkOut: s.check_out,
      adults: s.adults,
      children: s.children,
      childrenAges: s.children_ages ?? [],
      totalCents: q.totalCents,
      depositCents: q.depositCents,
      validUntil: q.validUntil,
      linkExpiresAt: null,
      paid: false,
      ratePlanId: s.rate_plan_id ?? null,
    });
    const earlier = ctx.effects.quotes.slice(0, -1);
    const together = [...ctx.effects.quotes].reduce(
      (sum, x) => sum + x.totalCents,
      0,
    );
    if (ctx.settings.quoting.photos === "with_quote")
      await addPhotos(ctx, s.unit_type_id);
    if (ctx.opportunityId && !ctx.sandbox) {
      await ctx.db
        .from("opportunities")
        .update({
          check_in: s.check_in,
          check_out: s.check_out,
          adults: s.adults,
          children: s.children,
          children_ages: s.children_ages ?? null,
          unit_type_id: s.unit_type_id,
          estimated_value_cents: q.totalCents,
        })
        .eq("id", ctx.opportunityId);
      await moveStage(ctx, "quoted");
    }
    return {
      quote_id: q.quoteId,
      unit_type: q.unitType,
      rate_plan: q.ratePlan,
      includes: q.includes,
      stay: stayLabel(s.check_in, s.check_out),
      nights: q.nights,
      people: peopleLabel(s),
      total: money(ctx, q.totalCents),
      ...(q.nights > 1
        ? { per_night: money(ctx, Math.round(q.totalCents / q.nights)) }
        : {}),
      deposit: money(ctx, q.depositCents),
      deposit_pct: q.depositPct,
      ...(earlier.length
        ? {
            together_total: money(ctx, together),
            together_note:
              "Suma de todo lo cotizado en este turno. Usala solo si es una misma propuesta en partes (dos tramos o dos unidades), no si son opciones para elegir. Si la acepta, la cierra una persona: handoff_to_human.",
          }
        : {}),
      price_valid_until: dayLabel(
        localDay(new Date(q.validUntil), ctx.timezone),
      ),
      next_step:
        "Todavía no hay link ni fecha guardada. Mandá la propuesta y cerrá preguntando si se la reservás. El link va recién cuando la persona diga que sí.",
      payment_options: q.paymentOptions.map((p) => ({
        method: methodLabel(p.method),
        total: money(ctx, p.totalCents),
      })),
    };
  },

  async create_payment_link(ctx, input) {
    const { quote_id } = z.object({ quote_id: z.uuid() }).parse(input);
    if (ctx.effects.quoteIds.includes(quote_id))
      return {
        error:
          "Esa cotización es de este mismo turno: la persona todavía no la vio. Mandá la propuesta, preguntá si se la reservás y dejá el link para cuando conteste que sí.",
      };
    if (ctx.effects.unavailable)
      return {
        error:
          "En este turno le estás diciendo que algo no se puede: no va ningún link. Ofrecé la alternativa y esperá su respuesta.",
      };
    const known = ctx.known.find((k) => k.id === quote_id);
    if (!known) return { error: "Cotización desconocida: cotizá de nuevo" };
    if (known.paid)
      return { error: "Esa seña ya está paga: no mandes otro link" };
    if (known.validUntil && Date.parse(known.validUntil) <= ctx.now.getTime())
      return {
        error:
          "El precio de esa cotización ya venció: cotizá de nuevo con build_quote y preguntá si se la reservás.",
      };
    const link = ctx.sandbox
      ? simulateLink(ctx, known)
      : await liveLink(ctx, known);
    if ("error" in link) return { error: link.error };
    ctx.effects.paymentLinks.push(link.url);
    ctx.effects.linkedQuoteIds.push(known.id);
    const reply = {
      url: link.url,
      summary: `${known.unitType}, ${stayLabel(known.checkIn, known.checkOut)}, ${peopleLabel(known)}. Total ${money(ctx, known.totalCents)}`,
      deposit: money(ctx, known.depositCents),
      held_minutes: HOLD_MINUTES,
      held_until: localHour(new Date(link.expiresAt), ctx.timezone),
      note: `Escribí en el mensaje el resumen en una línea, el monto de la seña y el link; que la unidad queda guardada 15 minutos mientras paga y que la reserva queda firme al pagar.${ctx.settings.bank_transfer ? " Si todavía no dijo cómo quiere pagar, sumá en una frase que también puede ser por transferencia." : ""}`,
    };
    if (ctx.sandbox) return reply;
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "payment_link_sent",
      dedupKey: `paylink:${known.id}`,
      source: "system",
      channel: ctx.channel,
      properties: { quote_id: known.id, simulated: link.simulated },
    });
    return reply;
  },

  async send_photos(ctx, input) {
    const { unit_type_id } = z.object({ unit_type_id: z.uuid() }).parse(input);
    if (ctx.settings.quoting.photos === "never")
      return { error: "El alojamiento no manda fotos por acá." };
    const n = await addPhotos(ctx, unit_type_id);
    return n
      ? { ok: true, note: "Las fotos salen junto con tu mensaje." }
      : {
          error:
            "No hay fotos cargadas de esa unidad: decí que se las pasan y derivá.",
        };
  },

  async note_for_team(ctx, input) {
    const n = z
      .object({
        kind: z.enum([
          "early_check_in",
          "late_check_out",
          "waitlist",
          "call",
          "other",
        ]),
        text: z.string().trim().min(3).max(400),
      })
      .parse(input);
    if (!ctx.sandbox) {
      // Si ya había un pedido igual abierto en esta charla, se actualiza en vez de repetirlo.
      const ref = `conversation:${ctx.conversationId}:${n.kind}`;
      const { data: open } = await strictReads(ctx.db)
        .from("tasks")
        .select("id")
        .eq("property_id", ctx.propertyId)
        .eq("source_ref", ref)
        .eq("status", "open")
        .limit(1)
        .maybeSingle();
      const { error } = open
        ? await ctx.db
            .from("tasks")
            .update({ details: n.text })
            .eq("id", open.id)
        : await ctx.db.from("tasks").insert({
            org_id: ctx.orgId,
            property_id: ctx.propertyId,
            type: n.kind === "waitlist" ? "sales_followup" : "request",
            title: NOTE_TITLE[n.kind],
            details: n.text,
            priority: n.kind === "call" ? "high" : "normal",
            origin: "message",
            source_ref: ref,
          });
      if (error) throw new Error(`nota para el equipo: ${error.message}`);
      if (n.kind === "call" && !open)
        await notifyManager(ctx.db, {
          orgId: ctx.orgId,
          propertyId: ctx.propertyId,
          conversationId: ctx.conversationId,
          guestId: ctx.guestId,
          kind: "task",
          managerPhone: ctx.settings.manager_phone,
          text: `Un huésped quiere hablar por teléfono. ${n.text}`,
          canWait: { now: ctx.now, timezone: ctx.timezone },
        });
    }
    return {
      ok: true,
      note:
        n.kind === "waitlist"
          ? "Quedó anotado. Decile que le avisan si se libera un lugar."
          : n.kind === "call"
            ? "El equipo ya está avisado. Decíselo en una frase, sin prometer a qué hora lo llaman, y ofrecé seguir por acá."
            : "Quedó anotado para recepción. Decile que está sujeto a disponibilidad: no lo prometas.",
    };
  },

  async agree_followup(ctx, input) {
    const a = z
      .object({ date: isoDate, hour: z.number().int().min(0).max(23) })
      .parse(input);
    const f = ctx.settings.followups;
    if (!f.enabled)
      return {
        error:
          "El hotel no manda seguimientos: no prometas escribirle. Decile que te escriba cuando lo decidan.",
      };
    const at = localToUtc(
      a.date,
      `${String(a.hour).padStart(2, "0")}:00`,
      ctx.timezone,
    );
    // Pasadas 24 horas sin que escriba, WhatsApp no deja mandar un mensaje común.
    const last = ctx.now.getTime() + 23.5 * 3_600_000;
    if (
      a.hour < f.from ||
      a.hour >= f.to ||
      at.getTime() <= ctx.now.getTime() ||
      at.getTime() > last
    )
      return {
        error: `Solo podés escribirle dentro de las próximas 23 horas y de ${f.from} a ${f.to}. Proponele otro momento o decile que te escriba cuando lo decidan.`,
      };
    ctx.effects.followupAt = at;
    return {
      ok: true,
      note: "Quedó agendado. Confirmáselo en pocas palabras, sin volver a preguntar.",
    };
  },

  async match_booking_price(ctx, input) {
    const { quote_id } = z.object({ quote_id: z.uuid() }).parse(input);
    return matchBookingPrice(ctx, quote_id);
  },

  async get_sales_levers(ctx, input) {
    const { reason } = z
      .object({ reason: z.enum(["price", "doubt", "comparison", "date"]) })
      .parse(input);
    const { data: offers } = await strictReads(ctx.db)
      .from("offers")
      .select("name, description, price_cents, category")
      .eq("property_id", ctx.propertyId)
      .eq("active", true)
      .limit(10);
    return {
      levers: ctx.settings.sales_levers
        .filter((l) => l.when.length === 0 || l.when.includes(reason))
        .map((l) => ({ kind: l.kind, text: l.text })),
      extras_to_offer: (offers ?? []).map((o) => ({
        name: o.name,
        price: money(ctx, Number(o.price_cents)),
      })),
      reminder: "Nunca bajes el precio ni ofrezcas descuentos.",
    };
  },

  async update_guest_profile(ctx, input) {
    const p = z
      .object({
        first_name: z.string().trim().max(60).optional(),
        last_name: z.string().trim().max(60).optional(),
        email: z.email().optional(),
        city: z.string().trim().max(80).optional(),
        occasion: z.string().trim().max(120).optional(),
        children_ages: z
          .array(z.number().int().min(0).max(17))
          .max(20)
          .optional(),
        has_pets: z.boolean().optional(),
        preferences: z.string().trim().max(300).optional(),
      })
      .parse(input);
    if (ctx.sandbox) return { ok: true };
    if (!ctx.guestId) return { ok: false };
    const { data: guest } = await ctx.db
      .from("guests")
      .select("first_name, last_name, display_name, email, notes")
      .eq("id", ctx.guestId)
      .single();
    const patch: Database["public"]["Tables"]["guests"]["Update"] = {};
    if (p.first_name) patch.first_name = p.first_name;
    if (p.last_name) patch.last_name = p.last_name;
    if (p.first_name || p.last_name)
      patch.display_name = [
        p.first_name ?? guest?.first_name,
        p.last_name ?? guest?.last_name,
      ]
        .filter(Boolean)
        .join(" ");
    if (p.email && !guest?.email) patch.email = p.email.toLowerCase();
    if (p.city) patch.city = p.city;
    if (p.children_ages) {
      patch.children_ages = p.children_ages;
      patch.has_children = p.children_ages.length > 0;
    }
    if (p.has_pets !== undefined) patch.has_pets = p.has_pets;
    if (p.preferences)
      patch.notes = [guest?.notes, p.preferences]
        .filter(Boolean)
        .join("\n")
        .slice(-2000);
    if (Object.keys(patch).length)
      await ctx.db.from("guests").update(patch).eq("id", ctx.guestId);
    if (ctx.opportunityId && (p.occasion || p.children_ages)) {
      await ctx.db
        .from("opportunities")
        .update({
          ...(p.occasion ? { occasion: p.occasion } : {}),
          ...(p.children_ages ? { children_ages: p.children_ages } : {}),
        })
        .eq("id", ctx.opportunityId);
    }
    return { ok: true };
  },

  async set_opportunity_stage(ctx, input) {
    const { stage, lost_reason } = z
      .object({
        stage: z.enum(["qualified", "quoted", "lost"]),
        lost_reason: z.string().trim().max(300).optional(),
      })
      .parse(input);
    if (stage === "lost" && !lost_reason)
      return {
        error: `Falta el motivo. Usá uno de: ${LOST_REASONS.join(", ")}`,
      };
    if (ctx.sandbox) return { ok: true };
    return (await moveStage(ctx, stage, lost_reason))
      ? { ok: true }
      : { ok: false };
  },

  async handoff_to_human(ctx, input) {
    const h = z
      .object({
        reason: z.string().trim().min(1).max(300),
        urgency: z.enum(["normal", "alta"]),
        summary: z.string().trim().min(1).max(400),
      })
      .parse(input);
    ctx.effects.handoff = h;
    return {
      ok: true,
      note: hasPauseText(ctx)
        ? "El aviso de que sigue una persona lo agrega el sistema: no lo escribas."
        : "Avisale a la persona, en una línea, que en un rato le escribe alguien del equipo.",
    };
  },

  async log_objection(ctx, input) {
    const o = z
      .object({
        type: z.enum([
          "precio",
          "fecha",
          "politica",
          "distancia",
          "comparacion",
          "otro",
        ]),
        text: z.string().trim().min(1).max(300),
      })
      .parse(input);
    if (ctx.sandbox) return { ok: true };
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "objection_logged",
      dedupKey: `objection:${ctx.conversationId}:${o.type}:${Date.now()}`,
      source: "system",
      channel: ctx.channel,
      properties: {
        type: o.type,
        text: o.text,
        conversation_id: ctx.conversationId,
      },
    });
    return { ok: true };
  },

  async bank_transfer_info(ctx) {
    const bt = ctx.settings.bank_transfer;
    if (!bt)
      return {
        error:
          "El alojamiento no cargó datos de transferencia. Ofrecé el link de pago o derivá.",
      };
    return {
      alias: bt.alias,
      holder: bt.holder,
      cbu: bt.cbu ?? undefined,
      bank: bt.bank ?? undefined,
      note: "Pedile el comprobante; lo verifica una persona del equipo.",
    };
  },

  async record_consent(ctx, input) {
    const c = z
      .object({
        channel: z.enum(["email", "whatsapp"]),
        text: z.string().trim().min(1).max(300),
      })
      .parse(input);
    if (ctx.sandbox) return { ok: true };
    if (!ctx.guestId) return { ok: false };
    const kind =
      c.channel === "email" ? "marketing_email" : "marketing_whatsapp";
    await ctx.db.from("consents").insert({
      org_id: ctx.orgId,
      guest_id: ctx.guestId,
      kind,
      granted: true,
      source: `conversacion_${ctx.channel}`,
      text_shown: c.text,
    });
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: "opt_in_granted",
      dedupKey: `optin:${ctx.guestId}:${kind}:${Date.now()}`,
      source: "system",
      channel: ctx.channel,
      properties: { kind },
    });
    return { ok: true };
  },

  async get_stay_info(ctx) {
    if (!ctx.guestId) return { error: "No hay reserva asociada" };
    const { data: r } = await strictReads(ctx.db)
      .from("reservations")
      .select(
        "check_in, check_out, status, total_cents, paid_cents, currency, unit_types(name)",
      )
      .eq("property_id", ctx.propertyId)
      .eq("guest_id", ctx.guestId)
      .in("status", ["tentative", "confirmed", "checked_in"])
      .gte("check_out", ctx.today)
      .order("check_in")
      .limit(1)
      .maybeSingle();
    if (!r)
      return {
        error: "No encontré una reserva vigente a nombre de esta persona",
      };
    return {
      check_in: r.check_in,
      check_out: r.check_out,
      unit_type: r.unit_types?.name,
      status: r.status,
      balance: formatMoney(
        Number(r.total_cents) - Number(r.paid_cents),
        r.currency === "USD" ? "USD" : "ARS",
      ),
    };
  },

  async log_unknown_question(ctx, input) {
    const q = z
      .object({
        question: z.string().trim().min(3).max(300),
        topic: z.string().trim().min(1).max(40).optional(),
      })
      .parse(input);
    const unknown = {
      ok: true,
      note: 'Decile a la persona "dejame confirmarlo y te escribo". No inventes el dato.',
    };
    if (ctx.sandbox) return unknown;
    const { data: lastIn } = await ctx.db
      .from("messages")
      .select("id")
      .eq("conversation_id", ctx.conversationId)
      .eq("direction", "in")
      .order("sent_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    await recordUnknownQuestion(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      conversationId: ctx.conversationId,
      messageId: lastIn?.id ?? null,
      guestId: ctx.guestId,
      channel: ctx.channel,
      question: q.question,
      topic: q.topic ?? null,
    });
    return unknown;
  },
};

async function moveStage(
  ctx: SellerContext,
  to: "qualified" | "quoted" | "lost",
  lostReason?: string,
): Promise<boolean> {
  if (!ctx.opportunityId) return false;
  const { data: opp } = await ctx.db
    .from("opportunities")
    .select("stage, qualified_at, quoted_at")
    .eq("id", ctx.opportunityId)
    .single();
  if (!opp || ["deposit_pending", "confirmed"].includes(opp.stage))
    return false;
  // Nunca vuelve para atrás sola: de cotizada no pasa a calificada.
  if (to === "qualified" && opp.stage !== "new") return true;
  const change = stageChange(opp, to, lostReason);
  if (!change.ok) return change.reason === "same_stage";
  await ctx.db
    .from("opportunities")
    .update(change.patch)
    .eq("id", ctx.opportunityId);
  if (change.event) {
    await track(ctx.db, {
      orgId: ctx.orgId,
      propertyId: ctx.propertyId,
      guestId: ctx.guestId,
      name: change.event,
      dedupKey: `${change.event}:${ctx.opportunityId}:ai`,
      source: "system",
      channel: ctx.channel,
      properties: {
        opportunity_id: ctx.opportunityId,
        by: "ai",
        lost_reason: change.patch.lost_reason ?? undefined,
      },
    });
    if (change.event === "lead_qualified")
      await enqueueConversions(ctx.db, {
        event: change.event,
        orgId: ctx.orgId,
        propertyId: ctx.propertyId,
        sourceId: ctx.opportunityId,
        opportunityId: ctx.opportunityId,
        guestId: ctx.guestId,
      });
  }
  return true;
}

/** Corre una herramienta. Los errores de validación vuelven como error para que Claude corrija. */
export async function runSellerTool(
  ctx: SellerContext,
  name: string,
  input: unknown,
): Promise<{ result: ToolResult; isError: boolean }> {
  const handler = handlers[name];
  ctx.effects.toolsUsed.push(name);
  if (!handler)
    return {
      result: { error: `Herramienta desconocida: ${name}` },
      isError: true,
    };
  try {
    const result = await handler(ctx, input);
    return { result, isError: typeof result.error === "string" };
  } catch (err) {
    if (err instanceof z.ZodError)
      return {
        result: {
          error: err.issues
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; "),
        },
        isError: true,
      };
    ctx.effects.readFailed = readFailure(err);
    // Las lecturas fallidas ya quedaron en Sentry con su detalle.
    if (!ctx.effects.readFailed)
      Sentry.captureException(err, {
        tags: { area: "vendedor", herramienta: name },
      });
    return {
      result: {
        error: "Falló la herramienta. Decí que lo confirmás y derivá.",
      },
      isError: true,
    };
  }
}

/** Usado por el aviso al encargado y por las pruebas. */
export { notifyManager };
