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
      formal: z.boolean().default(false),
      emojis: z.boolean().default(false),
      house_phrases: z.array(z.string().max(200)).default([]),
    })
    .default({ formal: false, emojis: false, house_phrases: [] }),
});

export type BotSettings = z.infer<typeof BotSettingsSchema>;

/** Lee la configuración desde properties.settings; lo que esté mal escrito vuelve al valor por defecto. */
export function botSettingsFrom(settings: unknown): BotSettings {
  const raw =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>).bot
      : undefined;
  const parsed = BotSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : BotSettingsSchema.parse({});
}

/** Horas sin actividad humana después de las que el bot vuelve solo a la conversación. */
export const HUMAN_PAUSE_HOURS = 12;

/**
 * Modo que corresponde a esta conversación: el forzado en la conversación manda sobre el del
 * alojamiento. Si una persona tomó el control y no pasaron 12 horas, el bot no responde.
 */
export function effectiveMode(
  propertyMode: BotMode,
  conversation: {
    bot_mode_override: BotMode | null;
    bot_state: string;
    last_human_at: string | null;
  },
  now: Date = new Date(),
): { mode: BotMode; resumeBot: boolean } {
  const base = conversation.bot_mode_override ?? propertyMode;
  if (conversation.bot_state === "handoff_requested")
    return { mode: "off", resumeBot: false };
  if (conversation.bot_state === "paused_by_human") {
    const last = conversation.last_human_at
      ? Date.parse(conversation.last_human_at)
      : 0;
    if (now.getTime() - last < HUMAN_PAUSE_HOURS * 3_600_000)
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
