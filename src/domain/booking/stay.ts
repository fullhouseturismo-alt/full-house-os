// Disponibilidad y precio de una estadía, sin llamadas externas: recibe los datos ya leídos
// (tipos de unidad, disponibilidad por noche, restricciones y tarifas) y decide qué se puede
// vender y cuánto cuesta. Lo usan el vendedor IA y, desde el día 7, el cotizador del panel.

export type StayRequest = {
  checkIn: string; // YYYY-MM-DD
  checkOut: string;
  adults: number;
  children: number;
  childrenAges?: number[];
};

export type UnitTypeInfo = {
  id: string;
  name: string;
  maxAdults: number;
  maxChildren: number;
  maxOccupancy: number;
};

export type NightAvailability = {
  unitTypeId: string;
  night: string;
  available: number;
  verified: boolean;
};

export type Restriction = {
  unitTypeId: string;
  ratePlanId: string | null;
  date: string;
  closed: boolean;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  minNights: number | null;
  maxNights: number | null;
};

export type Rate = {
  unitTypeId: string;
  ratePlanId: string;
  date: string;
  priceCents: number;
  extraAdultCents: number;
  extraChildCents: number;
};

export type StayData = {
  unitTypes: UnitTypeInfo[];
  nights: NightAvailability[];
  restrictions: Restriction[];
  rates: Rate[];
};

export type UnavailableReason =
  | "sold_out"
  | "capacity"
  | "min_nights"
  | "max_nights"
  | "closed"
  | "closed_to_arrival"
  | "closed_to_departure"
  | "no_rate";

export type StayOption = {
  unitTypeId: string;
  name: string;
  nights: number;
  unitsFree: number;
  verified: boolean;
  ok: boolean;
  reason?: UnavailableReason;
  minNights?: number;
};

/** Adultos incluidos en la tarifa base; desde el tercero se suma el adicional por adulto. */
export const BASE_ADULTS = 2;
/** Menores de esta edad no pagan adicional. */
export const FREE_CHILD_AGE = 3;

const DAY = 86_400_000;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  return Math.round(
    (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) /
      DAY,
  );
}

export function stayNights(checkIn: string, checkOut: string): string[] {
  const n = nightsBetween(checkIn, checkOut);
  return Array.from({ length: Math.max(0, n) }, (_, i) => addDays(checkIn, i));
}

function restrictionFor(
  data: StayData,
  unitTypeId: string,
  date: string,
): Restriction | undefined {
  return data.restrictions.find(
    (r) => r.unitTypeId === unitTypeId && r.date === date,
  );
}

function fitsCapacity(t: UnitTypeInfo, req: StayRequest): boolean {
  return (
    req.adults <= t.maxAdults &&
    req.children <= t.maxChildren &&
    req.adults + req.children <= t.maxOccupancy
  );
}

/** Evalúa cada tipo de unidad para la estadía pedida. */
export function evaluateStay(data: StayData, req: StayRequest): StayOption[] {
  const nights = stayNights(req.checkIn, req.checkOut);
  return data.unitTypes.map((t) => {
    const perNight = nights.map((n) =>
      data.nights.find((x) => x.unitTypeId === t.id && x.night === n),
    );
    const unitsFree = perNight.length
      ? Math.min(...perNight.map((x) => x?.available ?? 0))
      : 0;
    const verified =
      perNight.length > 0 && perNight.every((x) => x?.verified === true);
    const base = {
      unitTypeId: t.id,
      name: t.name,
      nights: nights.length,
      unitsFree: Math.max(0, unitsFree),
      verified,
    };
    const fail = (
      reason: UnavailableReason,
      extra: Partial<StayOption> = {},
    ): StayOption => ({ ...base, ok: false, reason, ...extra });

    if (!fitsCapacity(t, req)) return fail("capacity");
    if (nights.some((n) => restrictionFor(data, t.id, n)?.closed))
      return fail("closed");
    const arrival = restrictionFor(data, t.id, req.checkIn);
    if (arrival?.closedToArrival) return fail("closed_to_arrival");
    if (restrictionFor(data, t.id, req.checkOut)?.closedToDeparture)
      return fail("closed_to_departure");
    if (arrival?.minNights && nights.length < arrival.minNights)
      return fail("min_nights", { minNights: arrival.minNights });
    if (arrival?.maxNights && nights.length > arrival.maxNights)
      return fail("max_nights");
    if (
      nights.some(
        (n) => !data.rates.some((r) => r.unitTypeId === t.id && r.date === n),
      )
    )
      return fail("no_rate");
    if (unitsFree < 1) return fail("sold_out");
    return { ...base, ok: true };
  });
}

export type NightPrice = { date: string; cents: number };
export type StayPrice = {
  ratePlanId: string;
  nightly: NightPrice[];
  totalCents: number;
};

/** Precio de la estadía en un tipo de unidad y plan. null si falta tarifa alguna noche. */
export function priceStay(
  data: StayData,
  unitTypeId: string,
  ratePlanId: string,
  req: StayRequest,
): StayPrice | null {
  const extraAdults = Math.max(0, req.adults - BASE_ADULTS);
  const ages = req.childrenAges ?? [];
  // Sin edades se cobra a todos los chicos; con edades, solo a los de 3 años o más.
  const payingChildren =
    ages.length === req.children
      ? ages.filter((a) => a >= FREE_CHILD_AGE).length
      : req.children;
  const nightly: NightPrice[] = [];
  for (const date of stayNights(req.checkIn, req.checkOut)) {
    const rate = data.rates.find(
      (r) =>
        r.unitTypeId === unitTypeId &&
        r.ratePlanId === ratePlanId &&
        r.date === date,
    );
    if (!rate) return null;
    nightly.push({
      date,
      cents:
        rate.priceCents +
        extraAdults * rate.extraAdultCents +
        payingChildren * rate.extraChildCents,
    });
  }
  return {
    ratePlanId,
    nightly,
    totalCents: nightly.reduce((s, n) => s + n.cents, 0),
  };
}

/** Seña redondeada a pesos enteros. */
export function depositCents(totalCents: number, depositPct: number): number {
  return Math.round((totalCents * depositPct) / 100 / 100) * 100;
}

/**
 * Fechas cercanas con lugar para la misma cantidad de noches: se corre la llegada 1, -1, 2, -2...
 * días hasta windowDays, sin pasar de hoy. Devuelve hasta `limit` rangos.
 */
export function nearestAlternatives(
  data: StayData,
  req: StayRequest,
  today: string,
  windowDays = 14,
  limit = 3,
): { checkIn: string; checkOut: string; options: StayOption[] }[] {
  const n = nightsBetween(req.checkIn, req.checkOut);
  const found: { checkIn: string; checkOut: string; options: StayOption[] }[] =
    [];
  for (let d = 1; d <= windowDays && found.length < limit; d++) {
    for (const shift of [d, -d]) {
      const checkIn = addDays(req.checkIn, shift);
      if (checkIn < today) continue;
      const checkOut = addDays(checkIn, n);
      const options = evaluateStay(data, { ...req, checkIn, checkOut }).filter(
        (o) => o.ok,
      );
      if (options.length) found.push({ checkIn, checkOut, options });
      if (found.length >= limit) break;
    }
  }
  return found.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
}
