// Qué se guarda de lo que la IA extrajo de una charla. Reglas: lo que cargó una persona no se
// pisa (si la oportunidad es de una persona, solo se completan campos vacíos), una oportunidad
// ganada o perdida no cambia de datos ni de etapa, la ficha del huésped solo se completa si le
// falta el dato, y la etapa solo avanza de "nueva" a "calificada" cuando hay fechas y personas.
// Lógica pura.

export const OBJECTION_TYPES = [
  "precio",
  "fecha",
  "politica",
  "distancia",
  "comparacion",
  "otro",
] as const;
export type ObjectionType = (typeof OBJECTION_TYPES)[number];

export const INTENTS = [
  "booking",
  "info",
  "price_check",
  "change_or_cancel",
  "complaint",
  "other",
] as const;
export type Intent = (typeof INTENTS)[number];

export type Extracted = {
  check_in: string | null;
  check_out: string | null;
  adults: number | null;
  children: number | null;
  children_ages: number[];
  occasion: string | null;
  objections: { type: ObjectionType; text: string }[];
  intent: Intent;
  sentiment: number;
  suggested_stage: "new" | "qualified" | "quoted" | "lost";
  summary: string;
};

export type CurrentOpportunity = {
  stage: string;
  owner_type: string;
  check_in: string | null;
  check_out: string | null;
  adults: number | null;
  children: number | null;
  children_ages: number[] | null;
  occasion: string | null;
  objections: string[];
  qualified_at: string | null;
};

export type CurrentGuest = {
  has_children: boolean | null;
  children_ages: number[] | null;
};

export type OpportunityFields = {
  check_in?: string;
  check_out?: string;
  adults?: number;
  children?: number;
  children_ages?: number[];
  occasion?: string;
  objections?: string[];
};

export type ExtractionPlan = {
  opportunity: OpportunityFields;
  guest: { has_children?: boolean; children_ages?: number[] };
  /** Hay que pasarla de "nueva" a "calificada" (y registrar lead_qualified). */
  qualify: boolean;
  /** Con lo guardado más lo extraído, ¿hay fechas y personas? */
  hasDates: boolean;
  hasPeople: boolean;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const CLOSED = new Set(["confirmed", "lost"]);

function nights(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000,
  );
}

/** Fechas usables: formato válido, llegada hoy o después, salida posterior, hasta 60 noches. */
export function validStay(
  checkIn: string | null,
  checkOut: string | null,
  today: string,
): { check_in: string; check_out: string } | null {
  if (!checkIn || !checkOut || !ISO.test(checkIn) || !ISO.test(checkOut))
    return null;
  if (Number.isNaN(Date.parse(checkIn)) || Number.isNaN(Date.parse(checkOut)))
    return null;
  if (checkIn < today) return null;
  const n = nights(checkIn, checkOut);
  if (n < 1 || n > 60) return null;
  return { check_in: checkIn, check_out: checkOut };
}

export function planExtraction(
  x: Extracted,
  opp: CurrentOpportunity | null,
  guest: CurrentGuest | null,
  today: string,
): ExtractionPlan {
  const stay = validStay(x.check_in, x.check_out, today);
  const adults =
    x.adults !== null && x.adults >= 1 && x.adults <= 30 ? x.adults : null;
  const ages = x.children_ages.filter((a) => a >= 0 && a <= 17).slice(0, 20);
  const children =
    x.children !== null && x.children >= 0 && x.children <= 20
      ? x.children
      : ages.length || null;
  const occasion = x.occasion?.trim().slice(0, 120) || null;

  const o: OpportunityFields = {};
  let qualify = false;
  if (opp && !CLOSED.has(opp.stage)) {
    // Si la oportunidad es de una persona, solo se completan campos vacíos.
    const human = opp.owner_type === "human";
    const may = (current: unknown) =>
      !human || current === null || current === undefined;
    if (stay && may(opp.check_in) && may(opp.check_out)) {
      if (stay.check_in !== opp.check_in) o.check_in = stay.check_in;
      if (stay.check_out !== opp.check_out) o.check_out = stay.check_out;
    }
    if (adults !== null && may(opp.adults) && adults !== opp.adults)
      o.adults = adults;
    if (children !== null && may(opp.children) && children !== opp.children)
      o.children = children;
    if (
      ages.length &&
      (!human || !opp.children_ages?.length) &&
      ages.join(",") !== (opp.children_ages ?? []).join(",")
    )
      o.children_ages = ages;
    if (occasion && may(opp.occasion) && occasion !== opp.occasion)
      o.occasion = occasion;
    const merged = [
      ...new Set([...opp.objections, ...x.objections.map((ob) => ob.type)]),
    ];
    if (merged.length !== opp.objections.length) o.objections = merged;
  }

  const hasDates = Boolean(
    (o.check_in ?? opp?.check_in) && (o.check_out ?? opp?.check_out),
  );
  const hasPeople = Boolean(o.adults ?? opp?.adults);
  if (
    opp &&
    opp.stage === "new" &&
    opp.owner_type !== "human" &&
    hasDates &&
    hasPeople
  )
    qualify = true;

  const g: ExtractionPlan["guest"] = {};
  if (guest) {
    if (ages.length && !guest.children_ages?.length) g.children_ages = ages;
    if (guest.has_children === null && (ages.length || children !== null))
      g.has_children = (children ?? ages.length) > 0;
  }

  return { opportunity: o, guest: g, qualify, hasDates, hasPeople };
}
