// Fechas flojas (docs/MOTOR-CONTACTO.md): mira la ocupación desde dentro de una semana hasta el
// horizonte del hotel (30 días por defecto) en tramos de 7 días. Cada tramo se mide dos veces: las
// noches de viernes y sábado contra el objetivo de fin de semana, y el resto contra el de días de
// semana. Si alguna parte queda abajo, arma la propuesta de campaña: a quién (los que vinieron en esa
// época del año y no tienen reserva), con qué palanca y qué texto. Nunca baja el precio: las cinco
// palancas son paquete, nombre o temática, escasez real, bonus y reductores de riesgo.
import type { Block } from "@/domain/email/content";
import type { Rule } from "@/domain/email/segments";

export type DayOccupancy = { day: string; units: number; sold: number };

export type Targets = { weekday: number; weekend: number };

/** Qué parte del tramo quedó por debajo de su objetivo. */
export type Weak = "weekend" | "weekday" | "both";

export type Gap = {
  from: string;
  to: string;
  occupancy: number;
  /** Noches de domingo a jueves; null si el tramo no tiene. */
  weekdayOccupancy: number | null;
  /** Noches de viernes y sábado; null si el tramo no tiene. */
  weekendOccupancy: number | null;
  weak: Weak;
  /** Lo que más falta para llegar al objetivo (0,25 = 25 puntos), para ordenar. */
  shortfall: number;
  freeNights: number;
  weekendNights: number;
};

/** A partir de qué día se mira: antes ya no da el tiempo para que una campaña llene. */
export const GAP_LEAD_DAYS = 7;
export const DEFAULT_GAP_HORIZON_DAYS = 30;

const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
/** Noche de fin de semana: la del viernes y la del sábado. */
export const isWeekendNight = (d: string) => [5, 6].includes(weekday(d));
const round = (n: number) => Math.round(n * 1000) / 1000;

function occupancyOf(days: readonly DayOccupancy[]): number | null {
  const capacity = days.reduce((s, d) => s + d.units, 0);
  if (!capacity) return null;
  return days.reduce((s, d) => s + Math.min(d.sold, d.units), 0) / capacity;
}

/**
 * Tramos de 7 días entre la semana 1 y el horizonte con alguna parte por debajo de su objetivo, los
 * que más lejos están primero. El último tramo puede ser más corto (desde 3 días) para llegar justo
 * al horizonte. `days` arranca hoy.
 */
export function findGaps(
  days: readonly DayOccupancy[],
  targets: Targets | number,
  opts: { startOffset?: number; horizonDays?: number; max?: number } = {},
): Gap[] {
  const t =
    typeof targets === "number"
      ? { weekday: targets, weekend: targets }
      : targets;
  const start = opts.startOffset ?? GAP_LEAD_DAYS;
  const end = Math.min(
    days.length,
    opts.horizonDays ?? DEFAULT_GAP_HORIZON_DAYS,
  );
  const out: Gap[] = [];
  for (let i = start; i < end; i += 7) {
    const block = days.slice(i, Math.min(i + 7, end));
    if (block.length < 3) break;
    const all = occupancyOf(block);
    if (all === null) continue;
    const week = occupancyOf(block.filter((d) => !isWeekendNight(d.day)));
    const weekend = occupancyOf(block.filter((d) => isWeekendNight(d.day)));
    const weekdayShort = week === null ? 0 : t.weekday - week;
    const weekendShort = weekend === null ? 0 : t.weekend - weekend;
    if (weekdayShort <= 0 && weekendShort <= 0) continue;
    const capacity = block.reduce((s, d) => s + d.units, 0);
    const sold = block.reduce((s, d) => s + Math.min(d.sold, d.units), 0);
    out.push({
      from: block[0]!.day,
      to: block.at(-1)!.day,
      occupancy: round(all),
      weekdayOccupancy: week === null ? null : round(week),
      weekendOccupancy: weekend === null ? null : round(weekend),
      weak:
        weekdayShort > 0 && weekendShort > 0
          ? "both"
          : weekendShort > 0
            ? "weekend"
            : "weekday",
      shortfall: round(Math.max(weekdayShort, weekendShort)),
      freeNights: capacity - sold,
      weekendNights: block.filter((d) => isWeekendNight(d.day)).length,
    });
  }
  return out.sort((a, b) => b.shortfall - a.shortfall).slice(0, opts.max ?? 2);
}

/** Estación del año en Argentina para una fecha. */
export function seasonOf(
  day: string,
): "summer" | "autumn" | "winter" | "spring" {
  const m = Number(day.slice(5, 7));
  if (m === 12 || m <= 2) return "summer";
  if (m <= 5) return "autumn";
  if (m <= 8) return "winter";
  return "spring";
}

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];
const ddmm = (d: string) =>
  `${Number(d.slice(8, 10))}/${Number(d.slice(5, 7))}`;

export type Lever = "package" | "theme" | "scarcity" | "bonus" | "risk_reducer";

export const LEVER_TEXT: Record<Lever, string> = {
  package: "Paquete",
  theme: "Nombre o temática",
  scarcity: "Escasez real",
  bonus: "Bonus",
  risk_reducer: "Reductor de riesgo",
};

/**
 * Elige la palanca: escasez solo si de verdad quedan pocas noches; bonus si el hotel cargó uno;
 * fin de semana flojo, una escapada con nombre; días de semana flojos, un paquete de semana.
 */
export function leverFor(
  gap: Gap,
  opts: { benefit?: string | null; units: number },
): Lever {
  const nights = Math.max(
    1,
    Math.round((Date.parse(gap.to) - Date.parse(gap.from)) / 86_400_000) + 1,
  );
  const freePerNight = gap.freeNights / nights;
  // Escasez real: quedan pocas noches y la semana ya está más que a medio llenar.
  if (gap.occupancy >= 0.5 && freePerNight <= Math.max(1, opts.units * 0.2))
    return "scarcity";
  if (opts.benefit) return "bonus";
  // Si lo flojo es el fin de semana, una escapada con nombre; si son los días de semana, un paquete.
  return gap.weak === "weekday" ? "package" : "theme";
}

export type Proposal = {
  name: string;
  subject: string;
  previewText: string;
  rules: Rule[];
  segmentName: string;
  blocks: Block[];
};

export function proposalFor(
  gap: Gap,
  lever: Lever,
  hotel: { name: string; benefit?: string | null },
): Proposal {
  const month = MONTHS[Number(gap.from.slice(5, 7)) - 1]!;
  const season = seasonOf(gap.from);
  const seasonName = {
    summer: "verano",
    autumn: "otoño",
    winter: "invierno",
    spring: "primavera",
  }[season];
  const range = `del ${ddmm(gap.from)} al ${ddmm(gap.to)}`;
  const lines: Record<
    Lever,
    { subject: string; title: string; text: string; includes: string[] }
  > = {
    scarcity: {
      subject: `Quedan pocas noches ${range}`,
      title: `Últimas noches ${range}`,
      text: `Para esos días nos quedan pocas noches libres en ${hotel.name}. Si estabas pensando en volver, es el momento de elegir fecha.`,
      includes: [],
    },
    bonus: {
      subject: `Tu escapada de ${month} en ${hotel.name}`,
      title: `Volvé en ${month}`,
      text: `Si reservás directo con nosotros para ${range}, te esperamos con esto: ${hotel.benefit ?? ""}`,
      includes: hotel.benefit ? [hotel.benefit] : [],
    },
    theme: {
      subject: `Fin de semana de ${month} en ${hotel.name}`,
      title: `Escapada de ${month}`,
      text: `Un fin de semana para desenchufarse ${range}. Tenemos lugar y te ayudamos a armarlo.`,
      includes: [
        "Llegada temprano si la cabaña está lista",
        "Recomendaciones para el fin de semana",
      ],
    },
    package: {
      subject: `Unos días de ${month} en ${hotel.name}`,
      title: `Semana tranquila de ${month}`,
      text: `En la semana ${range} todo está más tranquilo: ideal para descansar sin gente.`,
      includes: ["Salida tarde si está libre", "Recomendaciones de la zona"],
    },
    risk_reducer: {
      subject: `Reservá ${range} sin riesgo`,
      title: `Reservá con tranquilidad`,
      text: `Si después no podés venir, te ayudamos a mover la fecha.`,
      includes: [],
    },
  };
  const l = lines[lever];
  return {
    name: `Fechas flojas ${range}`,
    subject: l.subject,
    previewText: `Tenemos lugar ${range}.`,
    segmentName: `Vinieron en ${seasonName} y no tienen reserva`,
    rules: [
      { campo: "season", valor: season },
      { campo: "no_future_booking", valor: "true" },
    ],
    blocks: [
      { type: "heading", text: l.title },
      { type: "text", text: "Hola {{nombre}}," },
      { type: "text", text: l.text },
      ...(l.includes.length
        ? [
            {
              type: "offer" as const,
              title: "Si reservás directo",
              text: "Sin costo extra:",
              includes: l.includes,
            },
          ]
        : []),
      { type: "button", label: "Ver disponibilidad", url: "" },
      {
        type: "whatsapp",
        label: "Consultar por WhatsApp",
        message: `Hola, quería consultar por ${range}.`,
      },
    ],
  };
}

/** Reactivación en temporada baja: los que no vuelven hace tiempo y no tienen reserva. */
export function reactivationFor(
  months: number,
  hotel: { name: string; benefit?: string | null },
): Proposal {
  return {
    name: `Reactivación: hace más de ${months} meses`,
    subject: `Hace un tiempo que no nos vemos`,
    previewText: `Te esperamos de nuevo en ${hotel.name}.`,
    segmentName: `No vienen hace más de ${months} meses`,
    rules: [
      { campo: "months_since_stay", valor: String(months) },
      { campo: "no_future_booking", valor: "true" },
    ],
    blocks: [
      { type: "heading", text: "Te extrañamos" },
      { type: "text", text: "Hola {{nombre}}," },
      {
        type: "text",
        text: `Hace un tiempo que no venís a ${hotel.name}. Si tenés ganas de una escapada, escribinos y te ayudamos a elegir las fechas.${hotel.benefit ? ` Si reservás directo: ${hotel.benefit}` : ""}`,
      },
      { type: "button", label: "Ver disponibilidad", url: "" },
      {
        type: "whatsapp",
        label: "Escribinos",
        message: "Hola, quería volver. ¿Qué fechas tienen?",
      },
    ],
  };
}
