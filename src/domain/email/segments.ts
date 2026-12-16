// Segmentos: grupos de huéspedes definidos por reglas que se cumplen todas a la vez. La lista se
// calcula en la base en el momento (segment_guests), así siempre está al día.
import { z } from "zod";

export const PARTIES = {
  couple: "Parejas",
  family: "Familias con chicos",
  group: "Grupos de adultos",
  solo: "Personas solas",
} as const;
export const SEASONS = {
  summer: "verano",
  autumn: "otoño",
  winter: "invierno",
  spring: "primavera",
} as const;

const int = (max: number) =>
  z
    .string()
    .regex(/^\d{1,9}$/)
    .refine((v) => Number(v) >= 1 && Number(v) <= max);

const VALUES = {
  party: z.enum(["couple", "family", "group", "solo"]),
  season: z.enum(["summer", "autumn", "winter", "spring"]),
  stays_count: int(100),
  spend_cents: z.string().regex(/^\d{3,13}$/),
  months_since_stay: int(60),
  no_future_booking: z.literal("true"),
  asked_not_booked: z.literal("true"),
  occasion: z.string().trim().min(2).max(60),
  city: z.string().trim().min(2).max(80),
  persona: z.uuid(),
  has_pets: z.literal("true"),
  email_opened: int(365),
  email_clicked: int(365),
  email_ignored: int(50),
} as const;
export type SegmentField = keyof typeof VALUES;

export const FIELD_NAMES = Object.keys(VALUES) as SegmentField[];
export type Rule = { campo: SegmentField; valor: string };

export function parseRule(raw: {
  campo?: unknown;
  valor?: unknown;
}): Rule | null {
  const campo = FIELD_NAMES.find((f) => f === raw.campo);
  if (!campo) return null;
  const v = VALUES[campo].safeParse(raw.valor);
  return v.success ? { campo, valor: v.data } : null;
}

/** Reglas guardadas, o null si alguna no se entiende (para no mandarle a gente de más). */
export function rulesFrom(definition: unknown): Rule[] | null {
  const list = (definition as { reglas?: unknown } | null)?.reglas;
  if (!Array.isArray(list)) return null;
  const rules = list.map((r) =>
    r && typeof r === "object" ? parseRule(r) : null,
  );
  return rules.every((r): r is Rule => r !== null) ? rules : null;
}

const plural = (n: string, one: string, many: string) =>
  `${n} ${n === "1" ? one : many}`;

export function describeRule(
  r: Rule,
  personas: ReadonlyMap<string, string> = new Map(),
): string {
  const v = r.valor;
  switch (r.campo) {
    case "party":
      return PARTIES[v as keyof typeof PARTIES].toLowerCase();
    case "season":
      return `vinieron en ${SEASONS[v as keyof typeof SEASONS]}`;
    case "stays_count":
      return `se alojaron al menos ${plural(v, "vez", "veces")}`;
    case "spend_cents":
      return `gastaron $ ${Math.round(Number(v) / 100).toLocaleString("es-AR")} o más en total`;
    case "months_since_stay":
      return `no vienen hace más de ${plural(v, "mes", "meses")}`;
    case "no_future_booking":
      return "no tienen una reserva futura";
    case "asked_not_booked":
      return "consultaron y nunca reservaron";
    case "occasion":
      return `consultaron por "${v}"`;
    case "city":
      return `son de ${v}`;
    case "persona":
      return `persona: ${personas.get(v) ?? "sin nombre"}`;
    case "has_pets":
      return "viajan con mascota";
    case "email_opened":
      return `abrieron un email en los últimos ${plural(v, "día", "días")}`;
    case "email_clicked":
      return `hicieron clic en un email en los últimos ${plural(v, "día", "días")}`;
    case "email_ignored":
      return `recibieron ${plural(v, "email", "emails")} o más y no abrieron ninguno`;
  }
}

export function describeRules(
  rules: readonly Rule[] | null,
  personas?: ReadonlyMap<string, string>,
): string {
  if (!rules)
    return "Tiene una regla que el sistema no entiende: volvé a crearlo.";
  if (!rules.length) return "Todos los huéspedes y contactos del alojamiento.";
  const t = rules.map((r) => describeRule(r, personas)).join("; ");
  return `${t[0]!.toUpperCase()}${t.slice(1)}.`;
}
