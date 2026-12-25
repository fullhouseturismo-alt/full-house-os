// Igualar el precio de Booking sin perder plata. Lógica pura: compara lo que se leyó de la captura
// con lo cotizado, calcula el límite y decide si se iguala o lo ve una persona. El límite es el
// precio de Booking que le deja al hotel lo mismo que una venta por Booking al precio normal:
// precio normal × (1 − comisión de Booking) ÷ (1 − comisión de Mercado Pago).
import { addDays } from "@/domain/booking/stay";

export type Fees = { bookingPct: number | null; mpPct: number | null };

/** Porcentaje en centésimas, para comparar con enteros: 17,5% es 1750. */
const bp = (pct: number) => Math.round(pct * 100);
const WHOLE = 10_000;

const parts = (
  normalCents: number,
  f: { bookingPct: number; mpPct: number },
) => ({
  keeps: BigInt(normalCents) * BigInt(WHOLE - bp(f.bookingPct)),
  mp: BigInt(WHOLE - bp(f.mpPct)),
});

/** El límite en centavos, para mostrárselo al dueño. Hacia arriba: nunca por debajo del real. */
export function matchLimitCents(
  normalCents: number,
  fees: { bookingPct: number; mpPct: number },
): number {
  const { keeps, mp } = parts(normalCents, fees);
  return Number((keeps + mp - BigInt(1)) / mp);
}

export type Capture = {
  /** "other": no es una captura de un precio de alojamiento. */
  kind: "stay_price" | "other";
  portal: "booking" | "other" | "unknown";
  hotel: string | null;
  unit: string | null;
  /** DD/MM o DD/MM/AAAA. */
  check_in: string | null;
  check_out: string | null;
  adults: number | null;
  children: number | null;
  /** Personas en total, si no separa adultos y chicos. */
  people: number | null;
  currency: "ARS" | "USD" | "other" | null;
  /** Total de la estadía con impuestos, en pesos o dólares. */
  total: number | null;
  refundable: "yes" | "no" | "unknown";
};

export type QuotedStay = {
  unitType: string;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  currency: "ARS" | "USD";
};

export type CaptureCheck =
  | { ok: true; cents: number; refundable: boolean | null }
  | { ok: false; reason: "mismatch" | "unreadable"; detail: string };

const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\d]+/u)
    .filter(Boolean);
/** Palabras que tiene cualquier alojamiento: no alcanzan para reconocerlo. */
const GENERIC = new Set(
  "hotel hoteles complejo cabana cabanas apart hosteria posada departamento departamentos casa casas de del la las el los y en".split(
    " ",
  ),
);

const has = (all: string[], some: string[]) =>
  some.length > 0 && some.every((w) => all.includes(w));

/** Lo que distingue a una unidad: "Cabaña Arroyo" se reconoce por "arroyo". */
function unitKey(name: string): string[] {
  const all = words(name);
  const own = all.filter((w) => !GENERIC.has(w));
  return own.length ? own : all;
}

/** ¿La unidad de la captura es la cotizada? Si también nombra a otra del hotel, no. */
export function sameUnit(
  seen: string,
  quoted: string,
  allUnits: string[],
): boolean {
  const s = words(seen);
  if (!has(s, unitKey(quoted))) return false;
  return !allUnits.some((u) => {
    const key = unitKey(u);
    return has(s, key) && !has(words(quoted), key);
  });
}

function sameDay(seen: string, iso: string): boolean | null {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(seen.trim());
  if (!m) return null;
  const [y, mo, d] = iso.split("-").map(Number);
  return (
    Number(m[1]) === d && Number(m[2]) === mo && (!m[3] || Number(m[3]) === y)
  );
}

/** Compara la captura con lo cotizado. Ante la duda no coincide: lo mira una persona. */
export function checkCapture(
  c: Capture,
  q: QuotedStay,
  hotel: { name: string; units: string[] },
): CaptureCheck {
  const missing: string[] = [];
  const inOk = c.check_in ? sameDay(c.check_in, q.checkIn) : null;
  const outOk = c.check_out ? sameDay(c.check_out, q.checkOut) : null;
  if (inOk === null || outOk === null) missing.push("las fechas");
  if (!c.unit) missing.push("la unidad");
  if (c.adults === null && c.people === null) missing.push("las personas");
  if (c.total === null || c.total <= 0 || !c.currency)
    missing.push("el precio total");
  const wrong: string[] = [];
  if (c.portal === "other") wrong.push("no es de Booking");
  const own = words(hotel.name).filter((w) => !GENERIC.has(w));
  if (c.hotel && own.length && !own.some((w) => words(c.hotel!).includes(w)))
    wrong.push("es de otro alojamiento");
  if (inOk === false || outOk === false) wrong.push("son otras fechas");
  if (c.unit && !sameUnit(c.unit, q.unitType, hotel.units))
    wrong.push(`es otra unidad (${c.unit.slice(0, 80)})`);
  const people =
    c.adults === null
      ? c.people === null || c.people === q.adults + q.children
      : c.adults === q.adults && (c.children ?? 0) === q.children;
  if (!people) wrong.push("es para otra cantidad de personas");
  if (c.currency && c.currency !== q.currency)
    wrong.push("está en otra moneda");
  if (wrong.length)
    return { ok: false, reason: "mismatch", detail: wrong.join(", ") };
  if (missing.length)
    return {
      ok: false,
      reason: "unreadable",
      detail: `no se ven ${missing.join(", ")}`,
    };
  return {
    ok: true,
    cents: Math.round(c.total! * 100),
    refundable: c.refundable === "unknown" ? null : c.refundable === "yes",
  };
}

export type MatchDecision =
  "matched" | "not_cheaper" | "below_limit" | "no_fees" | "rule";

/** Con la captura ya verificada: ¿se iguala? */
export function decideMatch(o: {
  normalCents: number;
  bookingCents: number;
  rule: "match" | "derive";
  fees: Fees;
}): MatchDecision {
  if (o.bookingCents >= o.normalCents) return "not_cheaper";
  if (o.rule === "derive") return "rule";
  const { bookingPct, mpPct } = o.fees;
  if (bookingPct === null || mpPct === null) return "no_fees";
  const { keeps, mp } = parts(o.normalCents, { bookingPct, mpPct });
  // Sin dividir: justo en el límite se iguala, un centavo menos no.
  return BigInt(o.bookingCents) * mp >= keeps ? "matched" : "below_limit";
}

/** Resultados en los que la captura coincidía y Booking estaba más barato. */
export const CHEAPER_OUTCOMES = ["matched", "below_limit", "no_fees", "rule"];

/**
 * Fechas que vienen en las que 2 o más huéspedes distintos mostraron un precio de Booking más bajo.
 * Se cuenta noche por noche, así dos estadías que se pisan en parte también suman.
 */
export function cheaperDates(
  cases: { conversationId: string; checkIn: string; checkOut: string }[],
  today: string,
): { from: string; to: string; guests: number }[] {
  const nights = new Map<string, Set<string>>();
  for (const c of cases)
    for (let d = c.checkIn; d < c.checkOut; d = addDays(d, 1))
      if (d >= today)
        nights.set(d, (nights.get(d) ?? new Set()).add(c.conversationId));
  const out: { from: string; to: string; who: Set<string> }[] = [];
  for (const d of [...nights.keys()].sort()) {
    const who = nights.get(d)!;
    if (who.size < 2) continue;
    const last = out.at(-1);
    if (last && last.to === d) {
      last.to = addDays(d, 1);
      for (const w of who) last.who.add(w);
    } else out.push({ from: d, to: addDays(d, 1), who: new Set(who) });
  }
  return out.map((r) => ({ from: r.from, to: r.to, guests: r.who.size }));
}
