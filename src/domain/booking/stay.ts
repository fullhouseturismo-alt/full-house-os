// Disponibilidad y precio de una estadía, sin llamadas externas: recibe los datos ya leídos
// (tipos de unidad, disponibilidad por noche, restricciones y tarifas) y decide qué se puede
// vender y cuánto cuesta. Es la base del cotizador único (quote.ts) que usan el vendedor IA,
// el panel y el motor de reservas.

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
  /** null: vale para todos los planes. */
  ratePlanId: string | null;
  /** null o ausente: vale para todos los canales. Con valor: solo al cotizar para ese canal. */
  channel?: string | null;
  date: string;
  closed: boolean;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  minNights: number | null;
  maxNights: number | null;
  /** Días mínimos entre hoy y la llegada. */
  minAdvanceDays?: number | null;
  /** Días máximos entre hoy y la llegada. */
  maxAdvanceDays?: number | null;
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
  | "min_advance"
  | "max_advance"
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
  /** Plan con el que se puede vender (el pedido o el primero que pasa las restricciones). */
  ratePlanId?: string;
};

/** Contexto de la cotización: plan, canal y hoy (para la anticipación). Todo opcional. */
export type StayContext = {
  /** Si viene, solo se evalúa ese plan. Si no, alcanza con que un plan se pueda vender. */
  ratePlanId?: string | null;
  /** Canal de venta (booking, airbnb, direct_whatsapp...). Activa restricciones de ese canal. */
  channel?: string | null;
  /** Hoy en la hora del alojamiento (YYYY-MM-DD). Sin hoy no se controla la anticipación. */
  today?: string;
  /** Orden de preferencia de planes cuando no se pide uno (ids). */
  planOrder?: string[];
};

/** Adultos incluidos en la tarifa base; desde el tercero se suma el adicional por adulto. */
export const BASE_ADULTS = 2;
/**
 * Menores de esta edad no pagan adicional. Sí ocupan lugar: cuentan para la capacidad
 * (máximo de chicos y ocupación total) igual que cualquier chico.
 */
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

/** Restricción combinada de un día: gana siempre la más restrictiva. */
export type MergedRestriction = {
  closed: boolean;
  closedToArrival: boolean;
  closedToDeparture: boolean;
  minNights: number | null;
  maxNights: number | null;
  minAdvanceDays: number | null;
  maxAdvanceDays: number | null;
};

const maxOf = (a: number | null, b: number | null | undefined) =>
  b == null ? a : a == null ? b : Math.max(a, b);
const minOf = (a: number | null, b: number | null | undefined) =>
  b == null ? a : a == null ? b : Math.min(a, b);

/**
 * Junta las filas que aplican a un tipo, día, plan y canal: las generales (sin plan y sin
 * canal), las del plan y las del canal. Cerrados se suman; mínimas toman la mayor; máximas
 * la menor.
 */
export function restrictionsFor(
  restrictions: Restriction[],
  unitTypeId: string,
  date: string,
  ratePlanId: string | null,
  channel: string | null,
): MergedRestriction | undefined {
  const rows = restrictions.filter(
    (r) =>
      r.unitTypeId === unitTypeId &&
      r.date === date &&
      (r.ratePlanId == null || r.ratePlanId === ratePlanId) &&
      (r.channel == null || r.channel === channel),
  );
  if (!rows.length) return undefined;
  return rows.reduce<MergedRestriction>(
    (m, r) => ({
      closed: m.closed || r.closed,
      closedToArrival: m.closedToArrival || r.closedToArrival,
      closedToDeparture: m.closedToDeparture || r.closedToDeparture,
      minNights: maxOf(m.minNights, r.minNights),
      maxNights: minOf(m.maxNights, r.maxNights),
      minAdvanceDays: maxOf(m.minAdvanceDays, r.minAdvanceDays),
      maxAdvanceDays: minOf(m.maxAdvanceDays, r.maxAdvanceDays),
    }),
    {
      closed: false,
      closedToArrival: false,
      closedToDeparture: false,
      minNights: null,
      maxNights: null,
      minAdvanceDays: null,
      maxAdvanceDays: null,
    },
  );
}

/** Capacidad: los bebés (menores de FREE_CHILD_AGE) cuentan igual que cualquier chico. */
function fitsCapacity(t: UnitTypeInfo, req: StayRequest): boolean {
  return (
    req.adults <= t.maxAdults &&
    req.children <= t.maxChildren &&
    req.adults + req.children <= t.maxOccupancy
  );
}

type PlanCheck = { reason: UnavailableReason; minNights?: number } | null;

/** Restricciones y tarifas de un plan para la estadía. null si se puede vender. */
function checkPlan(
  data: StayData,
  unitTypeId: string,
  ratePlanId: string,
  req: StayRequest,
  nights: string[],
  ctx: StayContext,
): PlanCheck {
  const channel = ctx.channel ?? null;
  const on = (date: string) =>
    restrictionsFor(data.restrictions, unitTypeId, date, ratePlanId, channel);
  if (nights.some((n) => on(n)?.closed)) return { reason: "closed" };
  const arrival = on(req.checkIn);
  if (arrival?.closedToArrival) return { reason: "closed_to_arrival" };
  if (on(req.checkOut)?.closedToDeparture)
    return { reason: "closed_to_departure" };
  // Estadía mínima y máxima: manda la restricción del día de llegada (como min_stay_arrival).
  if (arrival?.minNights && nights.length < arrival.minNights)
    return { reason: "min_nights", minNights: arrival.minNights };
  if (arrival?.maxNights && nights.length > arrival.maxNights)
    return { reason: "max_nights" };
  if (ctx.today) {
    const lead = nightsBetween(ctx.today, req.checkIn);
    if (arrival?.minAdvanceDays != null && lead < arrival.minAdvanceDays)
      return { reason: "min_advance" };
    if (arrival?.maxAdvanceDays != null && lead > arrival.maxAdvanceDays)
      return { reason: "max_advance" };
  }
  const hasRate = (date: string) =>
    data.rates.some(
      (r) =>
        r.unitTypeId === unitTypeId &&
        r.ratePlanId === ratePlanId &&
        r.date === date,
    );
  if (!nights.every(hasRate)) return { reason: "no_rate" };
  return null;
}

/** Planes candidatos de un tipo: el pedido, o todos los que tienen alguna tarifa (en orden). */
function candidatePlans(
  data: StayData,
  unitTypeId: string,
  ctx: StayContext,
): string[] {
  if (ctx.ratePlanId) return [ctx.ratePlanId];
  const withRates = [
    ...new Set(
      data.rates
        .filter((r) => r.unitTypeId === unitTypeId)
        .map((r) => r.ratePlanId),
    ),
  ];
  const order = ctx.planOrder ?? [];
  const rank = (id: string) => {
    const i = order.indexOf(id);
    return i === -1 ? order.length : i;
  };
  return withRates.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Evalúa cada tipo de unidad para la estadía pedida. */
export function evaluateStay(
  data: StayData,
  req: StayRequest,
  ctx: StayContext = {},
): StayOption[] {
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
    const plans = candidatePlans(data, t.id, ctx);
    if (!plans.length) {
      // Sin tarifas: igual se informan los cierres generales antes que la falta de tarifa.
      const general = checkPlan(data, t.id, "", req, nights, ctx);
      return fail(general?.reason ?? "no_rate", {
        minNights: general?.minNights,
      });
    }
    let firstFail: PlanCheck = null;
    let okPlan: string | undefined;
    for (const p of plans) {
      const check = checkPlan(data, t.id, p, req, nights, ctx);
      if (!check) {
        okPlan = p;
        break;
      }
      firstFail ??= check;
    }
    if (!okPlan && firstFail)
      return fail(firstFail.reason, { minNights: firstFail.minNights });
    if (unitsFree < 1) return fail("sold_out");
    return { ...base, ok: true, ratePlanId: okPlan };
  });
}

/** Cuántos chicos pagan adicional: sin edades (o incompletas) pagan todos; con edades, desde FREE_CHILD_AGE. */
export function payingChildren(req: StayRequest): number {
  const ages = req.childrenAges ?? [];
  return ages.length === req.children
    ? ages.filter((a) => a >= FREE_CHILD_AGE).length
    : req.children;
}

export type NightPrice = { date: string; cents: number };
export type NightBreakdown = NightPrice & {
  baseCents: number;
  extraAdultsCents: number;
  extraChildrenCents: number;
};
export type StayPrice = {
  ratePlanId: string;
  nightly: NightBreakdown[];
  totalCents: number;
};

/** Precio de la estadía en un tipo de unidad y plan, sin ajuste de canal. null si falta tarifa alguna noche. */
export function priceStay(
  data: StayData,
  unitTypeId: string,
  ratePlanId: string,
  req: StayRequest,
): StayPrice | null {
  const extraAdults = Math.max(0, req.adults - BASE_ADULTS);
  const kids = payingChildren(req);
  const nightly: NightBreakdown[] = [];
  for (const date of stayNights(req.checkIn, req.checkOut)) {
    const rate = data.rates.find(
      (r) =>
        r.unitTypeId === unitTypeId &&
        r.ratePlanId === ratePlanId &&
        r.date === date,
    );
    if (!rate) return null;
    const extraAdultsCents = extraAdults * rate.extraAdultCents;
    const extraChildrenCents = kids * rate.extraChildCents;
    nightly.push({
      date,
      baseCents: rate.priceCents,
      extraAdultsCents,
      extraChildrenCents,
      cents: rate.priceCents + extraAdultsCents + extraChildrenCents,
    });
  }
  return {
    ratePlanId,
    nightly,
    totalCents: nightly.reduce((s, n) => s + n.cents, 0),
  };
}

/**
 * Aplica un porcentaje (con hasta dos decimales, como numeric(6,2)) a un monto en centavos,
 * sin float: el % pasa a centésimos enteros y la cuenta se hace con BigInt. Redondeo al
 * `step` más cercano (1 = centavo, 100 = peso), mitades hacia arriba (lejos de cero).
 */
export function applyPct(cents: number, pct: number, step = 1): number {
  const bp = BigInt(Math.round(pct * 100)); // 15,5 % -> 1550
  const num = BigInt(cents) * (10_000n + bp);
  const den = 10_000n * BigInt(step);
  return Number(roundDiv(num, den) * BigInt(step));
}

/** División entera redondeando a la unidad más cercana, mitades lejos de cero. */
export function roundDiv(num: bigint, den: bigint): bigint {
  const neg = num < 0n !== den < 0n;
  const a = num < 0n ? -num : num;
  const b = den < 0n ? -den : den;
  const q = (a * 2n + b) / (2n * b);
  return neg ? -q : q;
}

/**
 * Seña: porcentaje del total redondeado a pesos (o dólares) enteros, mitades hacia arriba.
 * Nunca supera el total.
 */
export function depositCents(totalCents: number, depositPct: number): number {
  const bp = BigInt(Math.round(depositPct * 100));
  const raw = roundDiv(BigInt(totalCents) * bp, 10_000n * 100n) * 100n;
  return Math.min(Number(raw), totalCents);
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
  ctx: StayContext = {},
): { checkIn: string; checkOut: string; options: StayOption[] }[] {
  const n = nightsBetween(req.checkIn, req.checkOut);
  const found: { checkIn: string; checkOut: string; options: StayOption[] }[] =
    [];
  for (let d = 1; d <= windowDays && found.length < limit; d++) {
    for (const shift of [d, -d]) {
      const checkIn = addDays(req.checkIn, shift);
      if (checkIn < today) continue;
      const checkOut = addDays(checkIn, n);
      const options = evaluateStay(
        data,
        { ...req, checkIn, checkOut },
        { today, ...ctx },
      ).filter((o) => o.ok);
      if (options.length) found.push({ checkIn, checkOut, options });
      if (found.length >= limit) break;
    }
  }
  return found.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
}
