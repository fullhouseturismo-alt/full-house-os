// Lo que la persona eligió viaja en la dirección de la página (fechas, personas, idioma, tipo):
// se puede compartir, volver atrás y abrir desde el marco de la web del hotel. Acá se lee y se valida.
import { addDays, nightsBetween, type StayRequest } from "@/domain/booking/stay";
import { langFrom, type Lang } from "./settings";

export const MAX_NIGHTS = 30;
export const MAX_ADVANCE_DAYS = 540;

export type RawParams = Record<string, string | string[] | undefined>;
export type DateProblem = "past" | "order" | "too_long" | "too_far";

export type Search = {
  lang: Lang;
  adults: number;
  childrenAges: number[];
  checkIn: string | null;
  checkOut: string | null;
  problem: DateProblem | null;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export function isDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function dateProblem(checkIn: string, checkOut: string, today: string): DateProblem | null {
  if (checkIn < today) return "past";
  if (checkOut <= checkIn) return "order";
  if (nightsBetween(checkIn, checkOut) > MAX_NIGHTS) return "too_long";
  if (checkIn > addDays(today, MAX_ADVANCE_DAYS)) return "too_far";
  return null;
}

export function readSearch(p: RawParams, today: string): Search {
  const adults = Number(one(p.adults));
  const childrenAges = one(p.ages)
    .split(",")
    .filter((a) => /^\d{1,2}$/.test(a))
    .map(Number)
    .filter((a) => a <= 17)
    .slice(0, 8);
  // Si buscó antes de que cargara la página, llega la cantidad de chicos sin las edades: se toma 5,
  // la misma edad con la que arranca el formulario, y la persona la puede corregir ahí.
  const kids = Math.min(Number(one(p.kids)) || 0, 8);
  while (childrenAges.length < kids) childrenAges.push(5);
  const ci = one(p.in);
  const co = one(p.out);
  const dates = isDate(ci) && isDate(co);
  return {
    lang: langFrom(one(p.lang)),
    adults: Number.isInteger(adults) && adults >= 1 && adults <= 20 ? adults : 2,
    childrenAges,
    checkIn: dates ? ci : null,
    checkOut: dates ? co : null,
    problem: dates ? dateProblem(ci, co, today) : null,
  };
}

export function stayRequest(s: Search): StayRequest | null {
  return s.checkIn && s.checkOut && !s.problem
    ? {
        checkIn: s.checkIn,
        checkOut: s.checkOut,
        adults: s.adults,
        children: s.childrenAges.length,
        childrenAges: s.childrenAges,
      }
    : null;
}

/** Arma la consulta de la dirección sin los vacíos. */
export function searchQuery(
  s: Pick<Search, "lang" | "adults" | "childrenAges" | "checkIn" | "checkOut">,
  extra: Record<string, string | null | undefined> = {},
): string {
  const q = new URLSearchParams();
  if (s.checkIn) q.set("in", s.checkIn);
  if (s.checkOut) q.set("out", s.checkOut);
  q.set("adults", String(s.adults));
  if (s.childrenAges.length) q.set("ages", s.childrenAges.join(","));
  if (s.lang !== "es") q.set("lang", s.lang);
  for (const [k, v] of Object.entries(extra)) if (v) q.set(k, v);
  return q.toString();
}
