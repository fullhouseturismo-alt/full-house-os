// Pasa el formulario de la pantalla Asistente a la configuración del vendedor. Lo usan "Guardar" y
// "Probar como huésped" (que prueba lo que se ve en pantalla aunque no esté guardado), así las dos
// entienden lo mismo. Un dato fuera de los límites se explica: nunca se cambia en silencio.
import { normalizePhone } from "@/domain/identity/normalize";
import {
  BOT_MODES,
  BOOKING_PCT_MAX,
  BotSettingsSchema,
  DEFAULT_GUIDELINES,
  FOLLOWUP_TIERS,
  LEVER_KINDS,
  MP_PCT_MAX,
  REPLY_DELAY,
  ReplyDelaySchema,
  type BotSettings,
  type FollowupTier,
} from "./bot-settings";

export const TIER_LABELS: Record<FollowupTier, string> = {
  today: "Para hoy",
  days3: "De 1 a 3 días",
  days7: "De 4 a 7 días",
  later: "Más de una semana",
  none: "Sin fecha dicha",
};

const lines = (v: string) =>
  v
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);

/** "01-05" guardado como mes y día se muestra y se carga como día/mes. */
export const toDayMonth = (md: string) => md.split("-").reverse().join("/");
function toMonthDay(v: string): string | null {
  const m = /^(\d{1,2})\s*[/-]\s*(\d{1,2})$/.exec(v.trim());
  if (!m) return null;
  const [day, month] = [Number(m[1]), Number(m[2])];
  // Año bisiesto para aceptar el 29/2.
  const d = new Date(Date.UTC(2024, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function settingsFromForm(
  form: FormData,
): { ok: true; settings: BotSettings } | { ok: false; message: string } {
  const problems: string[] = [];
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const on = (name: string) => form.get(name) === "on";
  const int = (name: string, label: string, min: number, max: number) => {
    const n = Number(text(name) || NaN);
    if (!Number.isInteger(n) || n < min || n > max)
      problems.push(`${label} va de ${min} a ${max}.`);
    return n;
  };

  /** Porcentaje con coma o punto. Vacío: sin cargar. */
  const percent = (name: string, label: string, max: number) => {
    const raw = text(name).replace("%", "").trim().replace(",", ".");
    if (!raw) return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > max)
      problems.push(`${label} va de 0 a ${max}. Ejemplo: 15 o 17,5.`);
    return Math.round(n * 100) / 100;
  };

  const phoneRaw = text("manager_phone");
  const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
  if (phoneRaw && !phone)
    problems.push(
      "El teléfono del encargado no parece válido (ejemplo: 351 15 555 1234).",
    );
  const alias = text("bank_alias");
  const holder = text("bank_holder");
  if (Boolean(alias) !== Boolean(holder))
    problems.push("Para transferencia completá alias y titular.");
  const delay = ReplyDelaySchema.safeParse({
    min: Number(form.get("reply_delay_min")),
    max: Number(form.get("reply_delay_max")),
  });
  if (!delay.success)
    problems.push(
      `La demora va de ${REPLY_DELAY.min} a ${REPLY_DELAY.max} segundos, y la de los mensajes largos no puede ser menor que la de los cortos.`,
    );

  const officeFrom = int(
    "office_from",
    "La hora en que empieza a atender el equipo",
    0,
    23,
  );
  const officeTo = int(
    "office_to",
    "La hora en que deja de atender el equipo",
    1,
    24,
  );
  if (officeFrom >= officeTo)
    problems.push(
      "El horario del equipo tiene que terminar después de empezar.",
    );
  const season = ["season_from", "season_to"].map((n) => toMonthDay(text(n)));
  if (season.some((d) => !d))
    problems.push("La temporada baja va con día y mes, por ejemplo 01/05.");
  const from = int(
    "followups_from",
    "La primera hora de los seguimientos",
    6,
    20,
  );
  const to = int("followups_to", "La última hora de los seguimientos", 10, 23);
  if (from >= to)
    problems.push(
      "El horario de los seguimientos tiene que terminar después de empezar.",
    );
  const tiers = Object.fromEntries(
    FOLLOWUP_TIERS.map((t) => {
      const label = `en "${TIER_LABELS[t]}"`;
      const first = int(
        `followup_${t}_first`,
        `El primer seguimiento ${label}`,
        1,
        72,
      );
      const second = int(
        `followup_${t}_second`,
        `El segundo seguimiento ${label}`,
        2,
        240,
      );
      if (second <= first)
        problems.push(
          `El segundo seguimiento ${label} tiene que salir después del primero.`,
        );
      return [t, { first, second }];
    }),
  );
  const stopWhen = lines(text("stop_when"));
  if (stopWhen.some((l) => l.length > 200))
    problems.push(
      'Cada situación de "Freno cuando" puede tener hasta 200 letras.',
    );
  for (const [name, label, max] of [
    ["guidelines", "Las pautas de comunicación", 1500],
    ["includes", "Qué incluye el precio", 200],
    ["direct_benefit", "El beneficio por reservar directo", 300],
    ["after_quote_note", "El mensaje fijo después de cotizar", 300],
    ["pause_message", "El mensaje de pausa", 300],
    ["pause_alt_message", "El mensaje de pausa alternativo", 300],
    ["extra_bed", "El colchón o cama extra", 200],
    ["balance", "Cómo se paga el saldo", 200],
    ["zone_center", "La distancia al centro", 200],
    ["zone_rivers", "Ríos y balnearios", 200],
    ["zone_market", "El supermercado más cercano", 200],
    ["zone_road", "El camino hasta el alojamiento", 200],
    ["zone_food", "Dónde comer", 200],
    ["hotel_web", "La web del alojamiento", 200],
    ["payment_name", "El nombre en el link de pago", 120],
    ["contact", "Quién recibe al huésped", 200],
    ["location", "La ubicación", 300],
  ] as const)
    if (text(name).length > max)
      problems.push(`${label} puede tener hasta ${max} letras.`);
  const nights = text("pause_max_nights");
  const guidelines = text("guidelines").replace(/\r\n/g, "\n");
  const raw = {
    max_words: int(
      "max_words",
      "El largo máximo por turno (palabras)",
      25,
      150,
    ),
    human_pause_hours: int(
      "human_pause_hours",
      "La vuelta del asistente (horas)",
      1,
      168,
    ),
    max_nights: nights
      ? int("pause_max_nights", "El tope de noches", 1, 60)
      : null,
    min_guest_age: text("min_guest_age")
      ? int("min_guest_age", "La edad mínima para alojarse", 1, 21)
      : null,
  };
  const bookingPct = percent(
    "booking_commission_pct",
    "La comisión de Booking",
    BOOKING_PCT_MAX,
  );
  const mpPct = percent("mp_fee_pct", "Lo que cobra Mercado Pago", MP_PCT_MAX);
  if (problems.length) return { ok: false, message: problems[0]! };

  const parsed = BotSettingsSchema.safeParse({
    mode: (BOT_MODES as readonly string[]).includes(text("mode"))
      ? text("mode")
      : "shadow",
    assistant_name: text("assistant_name") || undefined,
    manager_name: text("manager_name") || undefined,
    manager_phone: phone,
    max_group: Number(text("max_group") || 10),
    reply_delay: delay.data,
    bank_transfer: alias
      ? {
          alias,
          holder,
          cbu: text("bank_cbu") || null,
          bank: text("bank_name") || null,
        }
      : null,
    sales_levers: LEVER_KINDS.flatMap((kind) =>
      lines(text(`lever_${kind}`)).map((t) => ({ kind, text: t })),
    ),
    tone: {
      emojis: on("emojis"),
      house_phrases: lines(text("house_phrases")),
    },
    // El modelo precargado sin cambios no se guarda: si mejora, el hotel recibe el nuevo.
    guidelines: guidelines === DEFAULT_GUIDELINES ? "" : guidelines,
    max_words: raw.max_words,
    brief: on("brief"),
    stop_when: stopWhen,
    quoting: {
      max_options: Number(text("max_options")),
      order: text("quote_order"),
      detail: text("quote_detail"),
      price_format: text("price_format"),
      includes: text("includes"),
      taxes: text("taxes"),
      photos: text("photos"),
      direct_benefit: text("direct_benefit"),
    },
    after_quote_note: text("after_quote_note"),
    offer_nearest: on("offer_nearest"),
    hotel: {
      min_guest_age: raw.min_guest_age,
      extra_bed: text("extra_bed"),
      balance: text("balance"),
      booking_rule: text("booking_rule"),
      booking_commission_pct: bookingPct,
      mp_fee_pct: mpPct,
      zone_center: text("zone_center"),
      zone_rivers: text("zone_rivers"),
      zone_market: text("zone_market"),
      zone_road: text("zone_road"),
      zone_food: text("zone_food"),
      web: text("hotel_web"),
      payment_name: text("payment_name"),
      contact: text("contact"),
      location: text("location"),
      ask_invoice: on("ask_invoice"),
    },
    auto_pause: {
      no_availability: on("pause_no_availability"),
      max_nights: raw.max_nights,
    },
    pause: {
      message: text("pause_message"),
      alt_message: text("pause_alt_message"),
      alt_when: text("pause_alt_when"),
      office_from: officeFrom,
      office_to: officeTo,
      season_from: season[0]!,
      season_to: season[1]!,
    },
    followups: { enabled: on("followups_enabled"), from, to, ...tiers },
    human_pause_hours: raw.human_pause_hours,
  });
  return parsed.success
    ? { ok: true, settings: parsed.data }
    : {
        ok: false,
        message:
          "Revisá los datos: algún campo es demasiado largo o está vacío.",
      };
}
