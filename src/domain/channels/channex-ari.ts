// Arma el envío de disponibilidad, tarifas y restricciones (ARI) hacia Channex a partir de lo que
// hay en la base. Puro: recibe filas y devuelve los "change objects" de la API, agrupando fechas
// seguidas con los mismos valores en un rango (date_from, date_to) para mandar lo mínimo.
// Reglas:
// - Disponibilidad por tipo y noche = availability() sin canal, menos el colchón reservado para
//   venta directa (bloqueos channel_buffer de cualquier OTA), nunca menor que 0.
// - Tarifas por plan de Channex (plan nuestro x tipo): plan por persona, precio para n adultos =
//   base + adicional por adulto desde el tercero. Sin precio cargado: cerrado (stop_sell).
// - Restricciones generales (sin canal) del tipo, del plan o de todos los planes: gana la más
//   restrictiva. min_nights -> min_stay_arrival, max_nights -> max_stay (0 = sin máximo),
//   closed -> stop_sell, CTA y CTD. Las restricciones por canal y la anticipación mínima y máxima
//   no tienen equivalente en el ARI de Channex: no se mandan.
// - Siempre se manda el juego completo de valores de cada fecha, así un cambio también borra.
import type {
  AvailabilityValue,
  RestrictionValue,
} from "@/integrations/channex/types";

export const OTA_CHANNELS = [
  "booking",
  "airbnb",
  "expedia",
  "despegar",
  "google",
  "agoda",
  "hostelworld",
] as const;

export type AvailabilityRow = {
  unit_type_id: string;
  night: string;
  available: number;
};
export type BufferRow = {
  unit_type_id: string;
  starts_on: string;
  ends_on: string;
  channel: string | null;
};
export type RateRow = {
  unit_type_id: string;
  rate_plan_id: string;
  date: string;
  price_cents: number;
  extra_adult_cents: number;
};
export type RestrictionRow = {
  unit_type_id: string;
  rate_plan_id: string | null;
  channel: string | null;
  date: string;
  min_nights: number | null;
  max_nights: number | null;
  closed: boolean;
  closed_to_arrival: boolean;
  closed_to_departure: boolean;
};
export type RatePlanTarget = {
  unitTypeId: string;
  ratePlanId: string;
  externalId: string;
  /** "per_person" (las opciones por ocupación) o "per_room" (un solo precio). */
  sellMode: "per_person" | "per_room";
  occupancies: number[];
};

export function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Fechas seguidas con el mismo valor se juntan en un rango. */
export function compress<V>(
  byDate: [string, V][],
  key: (v: V) => string,
): { from: string; to: string; value: V }[] {
  const sorted = [...byDate].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const out: { from: string; to: string; value: V; k: string }[] = [];
  for (const [date, value] of sorted) {
    const k = key(value);
    const last = out[out.length - 1];
    if (last && last.k === k && addDays(last.to, 1) === date) last.to = date;
    else out.push({ from: date, to: date, value, k });
  }
  return out.map(({ from, to, value }) => ({ from, to, value }));
}

function dateFields(from: string, to: string) {
  return from === to ? { date: from } : { date_from: from, date_to: to };
}

/** Noches de colchón por tipo y fecha que no se ofrecen a las OTAs (el máximo entre canales). */
export function bufferByNight(
  buffers: BufferRow[],
  from: string,
  to: string,
): Map<string, number> {
  const perChannel = new Map<string, number>();
  for (const b of buffers) {
    if (
      b.channel !== null &&
      !(OTA_CHANNELS as readonly string[]).includes(b.channel)
    )
      continue;
    for (const d of datesBetween(
      b.starts_on > from ? b.starts_on : from,
      addDays(b.ends_on, -1),
    )) {
      if (d > to) break;
      const k = `${b.unit_type_id}|${d}|${b.channel ?? "*"}`;
      perChannel.set(k, (perChannel.get(k) ?? 0) + 1);
    }
  }
  const out = new Map<string, number>();
  // Un colchón sin canal vale para todas las OTAs: se suma al de cada canal.
  const generic = new Map<string, number>();
  for (const [k, n] of perChannel) {
    const [type, d, ch] = k.split("|");
    if (ch === "*") generic.set(`${type}|${d}`, n);
  }
  for (const [k, n] of perChannel) {
    const [type, d, ch] = k.split("|");
    const tk = `${type}|${d}`;
    const total = ch === "*" ? n : n + (generic.get(tk) ?? 0);
    out.set(tk, Math.max(out.get(tk) ?? 0, total));
  }
  return out;
}

export function buildAvailabilityValues(input: {
  externalPropertyId: string;
  roomTypeByUnitType: Map<string, string>;
  availability: AvailabilityRow[];
  buffers: BufferRow[];
  from: string;
  to: string;
  /** Solo estas celdas (tipo y noche). Sin filtro: todas. */
  include?: (unitTypeId: string, date: string) => boolean;
}): AvailabilityValue[] {
  const buffer = bufferByNight(input.buffers, input.from, input.to);
  const perType = new Map<string, [string, number][]>();
  for (const a of input.availability) {
    if (a.night < input.from || a.night > input.to) continue;
    if (!input.roomTypeByUnitType.has(a.unit_type_id)) continue;
    if (input.include && !input.include(a.unit_type_id, a.night)) continue;
    const n = Math.max(
      0,
      a.available - (buffer.get(`${a.unit_type_id}|${a.night}`) ?? 0),
    );
    const list = perType.get(a.unit_type_id) ?? [];
    list.push([a.night, n]);
    perType.set(a.unit_type_id, list);
  }
  const values: AvailabilityValue[] = [];
  for (const [unitTypeId, list] of perType) {
    const roomTypeId = input.roomTypeByUnitType.get(unitTypeId)!;
    for (const r of compress(list, String))
      values.push({
        property_id: input.externalPropertyId,
        room_type_id: roomTypeId,
        availability: r.value,
        ...dateFields(r.from, r.to),
      } as AvailabilityValue);
  }
  return values;
}

/** Centavos a texto decimal ("12345.60"). */
export function centsText(cents: number): string {
  const c = BigInt(cents);
  return `${c / 100n}.${(c % 100n).toString().padStart(2, "0")}`;
}

type DayValues = {
  rate?: string;
  rates?: { occupancy: number; rate: string }[];
  min_stay_arrival: number;
  max_stay: number;
  closed_to_arrival: boolean;
  closed_to_departure: boolean;
  stop_sell: boolean;
};

/** Restricciones que aplican a un plan, tipo y fecha, combinadas: gana la más restrictiva. */
export function combineRestrictions(
  rows: RestrictionRow[],
): Omit<DayValues, "rate" | "rates"> {
  let min = 1;
  let max = 0;
  let closed = false;
  let cta = false;
  let ctd = false;
  for (const r of rows) {
    if (r.min_nights && r.min_nights > min) min = r.min_nights;
    if (r.max_nights && (max === 0 || r.max_nights < max)) max = r.max_nights;
    closed ||= r.closed;
    cta ||= r.closed_to_arrival;
    ctd ||= r.closed_to_departure;
  }
  return {
    min_stay_arrival: min,
    max_stay: max,
    closed_to_arrival: cta,
    closed_to_departure: ctd,
    stop_sell: closed,
  };
}

/** Precio por ocupación: base hasta 2 adultos, más el adicional por cada adulto desde el tercero. */
export function occupancyRates(
  rate: RateRow,
  occupancies: number[],
): { occupancy: number; rate: string }[] {
  return occupancies.map((occ) => ({
    occupancy: occ,
    rate: centsText(
      rate.price_cents + Math.max(0, occ - 2) * rate.extra_adult_cents,
    ),
  }));
}

export function buildRestrictionValues(input: {
  externalPropertyId: string;
  targets: RatePlanTarget[];
  rates: RateRow[];
  restrictions: RestrictionRow[];
  from: string;
  to: string;
  /** Solo estas celdas (plan de Channex y fecha). Sin filtro: todas. */
  include?: (target: RatePlanTarget, date: string) => boolean;
}): RestrictionValue[] {
  const rateBy = new Map<string, RateRow>();
  for (const r of input.rates)
    rateBy.set(`${r.unit_type_id}|${r.rate_plan_id}|${r.date}`, r);
  const resBy = new Map<string, RestrictionRow[]>();
  for (const r of input.restrictions) {
    if (r.channel !== null) continue; // las de canal no tienen equivalente en Channex
    const k = `${r.unit_type_id}|${r.date}`;
    const list = resBy.get(k) ?? [];
    list.push(r);
    resBy.set(k, list);
  }
  const values: RestrictionValue[] = [];
  const days = datesBetween(input.from, input.to);
  for (const t of input.targets) {
    const own = input.include ? days.filter((d) => input.include!(t, d)) : days;
    if (own.length === 0) continue;
    const list: [string, DayValues][] = own.map((d) => {
      const rows = (resBy.get(`${t.unitTypeId}|${d}`) ?? []).filter(
        (r) => r.rate_plan_id === null || r.rate_plan_id === t.ratePlanId,
      );
      const base = combineRestrictions(rows);
      const rate = rateBy.get(`${t.unitTypeId}|${t.ratePlanId}|${d}`);
      // Channex no acepta precio 0: sin tarifa cargada la fecha va cerrada.
      if (!rate || rate.price_cents <= 0)
        return [d, { ...base, stop_sell: true }];
      if (t.sellMode === "per_person" && t.occupancies.length > 0)
        return [d, { ...base, rates: occupancyRates(rate, t.occupancies) }];
      return [d, { ...base, rate: centsText(rate.price_cents) }];
    });
    for (const r of compress(list, (v) => JSON.stringify(v)))
      values.push({
        property_id: input.externalPropertyId,
        rate_plan_id: t.externalId,
        ...r.value,
        ...dateFields(r.from, r.to),
      } as RestrictionValue);
  }
  return values;
}

export type AriScope = "availability" | "rates" | "all";

/**
 * Un pedido de la cola: qué cambió (disponibilidad, tarifas o todo), en qué tipos y planes (null =
 * todos) y en qué fechas (rango incluido, o una lista suelta dentro del rango).
 */
export type AriSegment = {
  scope: AriScope;
  unitTypeIds: string[] | null;
  ratePlanIds: string[] | null;
  from: string;
  to: string;
  dates: string[] | null;
};

const SCOPES: readonly string[] = ["availability", "rates", "all"];
const listOrNull = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string")
    ? (v as string[])
    : null;

/** Pedido guardado en el outbox a segmento. Los viejos, sin scope, valen como "all". */
export function segmentFromPayload(p: {
  unit_type_ids?: unknown;
  rate_plan_ids?: unknown;
  dates?: unknown;
  scope?: unknown;
  from: string;
  to: string;
}): AriSegment {
  return {
    scope:
      typeof p.scope === "string" && SCOPES.includes(p.scope)
        ? (p.scope as AriScope)
        : "all",
    unitTypeIds: listOrNull(p.unit_type_ids),
    ratePlanIds: listOrNull(p.rate_plan_ids),
    from: p.from,
    to: p.to,
    dates: listOrNull(p.dates),
  };
}

function covers(seg: AriSegment, unitTypeId: string, date: string) {
  if (date < seg.from || date > seg.to) return false;
  if (seg.dates && !seg.dates.includes(date)) return false;
  return !seg.unitTypeIds || seg.unitTypeIds.includes(unitTypeId);
}

/** Celdas de disponibilidad (tipo y noche) que pidió algún segmento. */
export function availabilityCells(segments: AriSegment[]) {
  const own = segments.filter((s) => s.scope !== "rates");
  return (unitTypeId: string, date: string) =>
    own.some((s) => covers(s, unitTypeId, date));
}

/** Celdas de tarifas y restricciones (plan de Channex y fecha) que pidió algún segmento. */
export function rateCells(segments: AriSegment[]) {
  const own = segments.filter((s) => s.scope !== "availability");
  return (t: RatePlanTarget, date: string) =>
    own.some(
      (s) =>
        covers(s, t.unitTypeId, date) &&
        (!s.ratePlanIds || s.ratePlanIds.includes(t.ratePlanId)),
    );
}

/** Rango y tipos que cubren todos los segmentos (para leer la base una sola vez). */
export function segmentsSpan(
  segments: AriSegment[],
): { unitTypeIds: string[] | null; from: string; to: string } | null {
  if (segments.length === 0) return null;
  let all = false;
  const types = new Set<string>();
  let from = segments[0].from;
  let to = segments[0].to;
  for (const s of segments) {
    if (!s.unitTypeIds) all = true;
    else s.unitTypeIds.forEach((t) => types.add(t));
    if (s.from < from) from = s.from;
    if (s.to > to) to = s.to;
  }
  return { unitTypeIds: all ? null : [...types].sort(), from, to };
}

/**
 * Lo que se manda por un grupo de segmentos: valores de disponibilidad solo para los segmentos de
 * disponibilidad y de tarifas solo para los de tarifas, cada uno con sus celdas. Una lista vacía
 * = ese pedido no se hace (un cambio de tarifa no toca /availability).
 */
export function buildAriCalls(input: {
  externalPropertyId: string;
  segments: AriSegment[];
  roomTypeByUnitType: Map<string, string>;
  targets: RatePlanTarget[];
  availability: AvailabilityRow[];
  buffers: BufferRow[];
  rates: RateRow[];
  restrictions: RestrictionRow[];
  from: string;
  to: string;
}): { availability: AvailabilityValue[]; restrictions: RestrictionValue[] } {
  const wantsAvailability = input.segments.some((s) => s.scope !== "rates");
  const wantsRates = input.segments.some((s) => s.scope !== "availability");
  return {
    availability: wantsAvailability
      ? buildAvailabilityValues({
          externalPropertyId: input.externalPropertyId,
          roomTypeByUnitType: input.roomTypeByUnitType,
          availability: input.availability,
          buffers: input.buffers,
          from: input.from,
          to: input.to,
          include: availabilityCells(input.segments),
        })
      : [],
    restrictions: wantsRates
      ? buildRestrictionValues({
          externalPropertyId: input.externalPropertyId,
          targets: input.targets,
          rates: input.rates,
          restrictions: input.restrictions,
          from: input.from,
          to: input.to,
          include: rateCells(input.segments),
        })
      : [],
  };
}

/** Parte una lista en tandas de a `size` (para no mandar cuerpos gigantes). */
export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
