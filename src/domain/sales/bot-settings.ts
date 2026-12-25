// Configuración del vendedor IA de cada alojamiento (properties.settings.bot): modo, nombre,
// encargado al que se avisa, transferencia, palancas de venta y tono. Con valores por defecto
// seguros: si no hay nada cargado, el vendedor arranca en modo sombra.
import { z } from "zod";

export const BOT_MODES = ["off", "shadow", "copilot", "autopilot"] as const;
export type BotMode = (typeof BOT_MODES)[number];

export const LEVER_KINDS = [
  "package",
  "theme",
  "scarcity",
  "bonus",
  "risk_reducer",
] as const;

/** Límites de la demora antes de contestar, en segundos (pedido de Matías, 24/12/2026). */
export const REPLY_DELAY = { min: 2, max: 30 } as const;
const delaySeconds = z.number().int().min(REPLY_DELAY.min).max(REPLY_DELAY.max);
export const ReplyDelaySchema = z
  .object({ min: delaySeconds, max: delaySeconds })
  .refine((d) => d.min <= d.max);
const DEFAULT_REPLY_DELAY = { min: 4, max: 20 };

/** Modelo de pautas que aparece precargado en la pantalla: el hotel lo edita a gusto. */
export const DEFAULT_GUIDELINES = `Trato cercano y siempre de vos, como alguien del hotel que contesta desde su celular.
Primero lo que sí hay; lo que no se puede, en una frase.
Frases cortas. Un solo detalle del lugar por mensaje, el que más le sirva a quien pregunta.`;

/** Cercanía de la fecha consultada: cuanto más cerca, antes sale el seguimiento. */
export const FOLLOWUP_TIERS = [
  "today",
  "days3",
  "days7",
  "later",
  "none",
] as const;
export type FollowupTier = (typeof FOLLOWUP_TIERS)[number];
/** Horas desde el último mensaje hasta el primer y el segundo seguimiento. */
export const DEFAULT_FOLLOWUP_HOURS: Record<
  FollowupTier,
  { first: number; second: number }
> = {
  today: { first: 1, second: 6 },
  days3: { first: 4, second: 20 },
  days7: { first: 6, second: 22 },
  later: { first: 20, second: 72 },
  none: { first: 20, second: 72 },
};
const tierHours = (t: FollowupTier) =>
  z
    .object({
      first: z.number().int().min(1).max(72),
      second: z.number().int().min(2).max(240),
    })
    .refine((h) => h.second > h.first)
    .default(DEFAULT_FOLLOWUP_HOURS[t])
    .catch(DEFAULT_FOLLOWUP_HOURS[t]);
const MonthDay = z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);

/** Un grupo de opciones: si algo está mal guardado, ese grupo vuelve al de fábrica y el resto queda. */
function group<T extends z.ZodRawShape>(shape: T) {
  const o = z.object(shape);
  const base = () => o.parse({});
  return o.default(base as never).catch(base as never);
}

export const BOOKING_PCT_MAX = 40;
export const MP_PCT_MAX = 20;
const pct = (max: number) =>
  z.number().min(0).max(max).nullable().default(null).catch(null);

export const BotSettingsSchema = z.object({
  mode: z.enum(BOT_MODES).default("shadow"),
  assistant_name: z.string().trim().min(1).max(40).default("Sofía"),
  manager_name: z.string().trim().min(1).max(60).default("el encargado"),
  /** Teléfono del encargado en E.164 (+549...), para avisos por WhatsApp. */
  manager_phone: z.string().trim().max(20).nullish(),
  max_group: z.number().int().min(2).max(100).default(10),
  /**
   * Segundos de espera antes de responder: mínimo y máximo (se elige según el largo). Un valor
   * fuera de los límites vuelve al de fábrica sin perder el resto de la configuración.
   */
  reply_delay:
    ReplyDelaySchema.default(DEFAULT_REPLY_DELAY).catch(DEFAULT_REPLY_DELAY),
  bank_transfer: z
    .object({
      alias: z.string().trim().max(60),
      holder: z.string().trim().max(120),
      cbu: z.string().trim().max(30).nullish(),
      bank: z.string().trim().max(60).nullish(),
    })
    .nullish(),
  sales_levers: z
    .array(
      z.object({
        kind: z.enum(LEVER_KINDS),
        text: z.string().trim().min(1).max(400),
        when: z
          .array(z.enum(["price", "doubt", "comparison", "date"]))
          .default([]),
      }),
    )
    .default([]),
  tone: z
    .object({
      emojis: z.boolean().default(false),
      house_phrases: z.array(z.string().max(200)).default([]),
    })
    .default({ emojis: false, house_phrases: [] }),
  /** Pautas de comunicación en texto libre. Vacío: las de fábrica. */
  guidelines: z.string().trim().max(1500).default("").catch(""),
  /** Palabras por turno, sin contar el link ni el mensaje fijo. */
  max_words: z.number().int().min(25).max(150).default(60).catch(60),
  /** Respuesta reducida: un solo mensaje, directo al precio. */
  brief: z.boolean().default(false).catch(false),
  /** Situaciones extra en las que frena y pasa con una persona. */
  stop_when: z
    .array(z.string().trim().min(1).max(200))
    .max(10)
    .default([])
    .catch([]),
  quoting: group({
    max_options: z.number().int().min(1).max(3).default(1),
    order: z.enum(["best_fit", "price_asc", "price_desc"]).default("best_fit"),
    detail: z.enum(["short", "full"]).default("short"),
    price_format: z.enum(["total", "total_and_night"]).default("total"),
    /** Qué incluye el precio, en una línea. */
    includes: z.string().trim().max(200).default(""),
    taxes: z.enum(["unset", "included", "excluded"]).default("unset"),
    photos: z.enum(["never", "on_request", "with_quote"]).default("on_request"),
    /** Qué gana quien reserva directo y no por un portal. */
    direct_benefit: z.string().trim().max(300).default(""),
  }),
  /** Se agrega tal cual a toda cotización. */
  after_quote_note: z.string().trim().max(300).default("").catch(""),
  offer_nearest: z.boolean().default(true).catch(true),
  /**
   * Datos del hotel que el vendedor necesita para no adivinar. Todo vacío de fábrica: lo que falta
   * no se afirma, lo contesta una persona.
   */
  hotel: group({
    /** Edad mínima para alojarse. null: recibe chicos según la política de chicos. */
    min_guest_age: z.number().int().min(1).max(21).nullable().default(null),
    /** Colchón o cama extra: si se puede y cuánto sale. */
    extra_bed: z.string().trim().max(200).default(""),
    /** Con qué se paga el saldo. */
    balance: z.string().trim().max(200).default(""),
    /**
     * Si muestran un precio más bajo en Booking: igualar con límite, o no igualar y derivar. Lo
     * guardado con la opción anterior ("benefit") pasa a la de fábrica.
     */
    booking_rule: z.enum(["match", "derive"]).default("match").catch("match"),
    /** Comisiones para calcular el límite. Sin las dos cargadas no se iguala. */
    booking_commission_pct: pct(BOOKING_PCT_MAX),
    mp_fee_pct: pct(MP_PCT_MAX),
    zone_center: z.string().trim().max(200).default(""),
    zone_rivers: z.string().trim().max(200).default(""),
    zone_market: z.string().trim().max(200).default(""),
    zone_road: z.string().trim().max(200).default(""),
    zone_food: z.string().trim().max(200).default(""),
    web: z.string().trim().max(200).default(""),
    /** Nombre que ve el huésped en el link de pago. */
    payment_name: z.string().trim().max(120).default(""),
    /** Quién recibe en el alojamiento, con su teléfono. */
    contact: z.string().trim().max(200).default(""),
    location: z.string().trim().max(300).default(""),
    /** Después de la seña pregunta si necesita factura A o B. */
    ask_invoice: z.boolean().default(false),
  }),
  auto_pause: group({
    no_availability: z.boolean().default(false),
    /** Estadías de más de N noches pasan a una persona. null: no frena por eso. */
    max_nights: z.number().int().min(1).max(60).nullable().default(null),
  }),
  pause: group({
    /** Lo que recibe el huésped cuando el bot frena. Vacío: lo escribe el vendedor. */
    message: z.string().trim().max(300).default(""),
    alt_message: z.string().trim().max(300).default(""),
    alt_when: z.enum(["off_hours", "low_season"]).default("off_hours"),
    office_from: z.number().int().min(0).max(23).default(9),
    office_to: z.number().int().min(1).max(24).default(21),
    season_from: MonthDay.default("05-01"),
    season_to: MonthDay.default("06-30"),
  }),
  followups: group({
    enabled: z.boolean().default(true),
    from: z.number().int().min(6).max(20).default(9),
    to: z.number().int().min(10).max(23).default(21),
    today: tierHours("today"),
    days3: tierHours("days3"),
    days7: tierHours("days7"),
    later: tierHours("later"),
    none: tierHours("none"),
  }),
  /** Horas sin actividad del equipo después de las que el bot vuelve solo. */
  human_pause_hours: z.number().int().min(1).max(168).default(12).catch(12),
});

export type BotSettings = z.infer<typeof BotSettingsSchema>;

/** Lee la configuración desde properties.settings; lo que esté mal escrito vuelve al valor por defecto. */
export function botSettingsFrom(settings: unknown): BotSettings {
  const raw =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>).bot
      : undefined;
  const parsed = BotSettingsSchema.safeParse(raw ?? {});
  const s = parsed.success ? parsed.data : BotSettingsSchema.parse({});
  // Sin beneficio propio, vale el que ya muestra la web de reservas.
  const web = (settings as { booking_engine?: { benefit?: unknown } } | null)
    ?.booking_engine?.benefit;
  if (!s.quoting.direct_benefit && typeof web === "string")
    s.quoting = { ...s.quoting, direct_benefit: web.trim().slice(0, 300) };
  return s;
}

/** Texto de pausa que toca ahora: el alternativo fuera de horario o en temporada baja, según se eligió. */
export function pauseMessage(
  p: BotSettings["pause"],
  local: { hour: number; monthDay: string },
): string {
  if (!p.alt_message) return p.message;
  const alt =
    p.alt_when === "off_hours"
      ? local.hour < p.office_from || local.hour >= p.office_to
      : p.season_from <= p.season_to
        ? local.monthDay >= p.season_from && local.monthDay <= p.season_to
        : local.monthDay >= p.season_from || local.monthDay <= p.season_to;
  return alt ? p.alt_message : p.message;
}

/**
 * Modo que corresponde a esta conversación: el forzado en la conversación manda sobre el del
 * alojamiento. Si una persona tomó el control y no pasaron las horas de pausa, el bot no responde.
 */
export function effectiveMode(
  propertyMode: BotMode,
  conversation: {
    bot_mode_override: BotMode | null;
    bot_state: string;
    last_human_at: string | null;
  },
  now: Date = new Date(),
  pauseHours = 12,
): { mode: BotMode; resumeBot: boolean } {
  const base = conversation.bot_mode_override ?? propertyMode;
  if (conversation.bot_state === "handoff_requested")
    return { mode: "off", resumeBot: false };
  if (conversation.bot_state === "paused_by_human") {
    const last = conversation.last_human_at
      ? Date.parse(conversation.last_human_at)
      : 0;
    if (now.getTime() - last < pauseHours * 3_600_000)
      return { mode: "off", resumeBot: false };
    return { mode: base, resumeBot: true };
  }
  return { mode: base, resumeBot: false };
}

/** Demora antes de responder, entre el mínimo y el máximo según el largo del texto. */
export function replyDelaySeconds(
  text: string,
  delay: { min: number; max: number },
): number {
  const span = Math.max(0, delay.max - delay.min);
  return Math.round(delay.min + Math.min(1, text.length / 500) * span);
}
