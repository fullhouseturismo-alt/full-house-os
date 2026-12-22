// Tarifas y restricciones por rango: el hotel elige tipos de unidad, plan, fechas y días de la
// semana, y se escribe una fila por fecha (upsert por la clave única de rates y restrictions)
// tocando solo los campos que mandó. También copia una temporada a otras fechas con un ajuste
// opcional en %. Después de escribir encola la actualización de ARI hacia los canales.
//
// El ajuste de copySeason puede ser para arriba o para abajo: es el tarifario del propio hotel.
// La regla "el precio no se toca" es para el vendedor IA y las sugerencias de revenue, no para
// lo que decide el hotel en su tarifario.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { addDays, nightsBetween, roundDiv } from "@/domain/booking/stay";
import { enqueueAriPush } from "./inventory";

type Db = SupabaseClient<Database>;
type Channel = Database["public"]["Enums"]["booking_channel"];
type RateInsert = Database["public"]["Tables"]["rates"]["Insert"];
type RestrictionInsert = Database["public"]["Tables"]["restrictions"]["Insert"];

/** Máximo de días de un rango (dos años): evita escribir miles de filas por error. */
export const MAX_RANGE_DAYS = 731;
const CHUNK = 500;

/** Día de la semana de una fecha YYYY-MM-DD: 0 domingo ... 6 sábado. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/**
 * Fechas entre `from` y `to` (las dos incluidas) que caen en `weekdays` (0 domingo ... 6 sábado).
 * Sin días de la semana, todas.
 */
export function expandRange(
  from: string,
  to: string,
  weekdays: number[] = [],
): string[] {
  const n = nightsBetween(from, to);
  if (n < 0) return [];
  const days = new Set(weekdays);
  const all = Array.from({ length: n + 1 }, (_, i) => addDays(from, i));
  return days.size ? all.filter((d) => days.has(weekdayOf(d))) : all;
}

/**
 * Mismo día de la semana un año después (364 días, o 371 si así queda más cerca de la misma
 * fecha). Sirve para proponer el destino al copiar una temporada.
 */
export function sameWeekdayNextYear(date: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y + 1, m - 1, d)).toISOString().slice(0, 10);
  const a = addDays(date, 364);
  const b = addDays(date, 371);
  return Math.abs(nightsBetween(a, target)) <=
    Math.abs(nightsBetween(b, target))
    ? a
    : b;
}

/**
 * Ajuste de precio de una copia de temporada: `pct` con hasta dos decimales, redondeado a pesos
 * (o dólares) enteros, mitades para arriba. Sin float: la cuenta va en BigInt.
 */
export function adjustPrice(cents: number, pct: number): number {
  if (!pct) return cents;
  const bp = BigInt(Math.round(pct * 100));
  return Number(
    roundDiv(BigInt(cents) * (10_000n + bp), 10_000n * 100n) * 100n,
  );
}

export type RateRangeInput = {
  propertyId: string;
  unitTypeIds: string[];
  /** Plan. Obligatorio para precios. En restricciones, null = vale para todos los planes. */
  ratePlanId: string | null;
  from: string;
  to: string;
  /** 0 domingo ... 6 sábado. Vacío: todos los días. */
  weekdays: number[];
  priceCents?: number;
  extraAdultCents?: number;
  extraChildCents?: number;
  /** undefined: no se toca. null: se borra. */
  minNights?: number | null;
  maxNights?: number | null;
  minAdvanceDays?: number | null;
  maxAdvanceDays?: number | null;
  closed?: boolean;
  closedToArrival?: boolean;
  closedToDeparture?: boolean;
  /** Restricción solo para ese canal. null o ausente: para todos. Las tarifas no van por canal. */
  channel?: Channel | null;
};

type Scope = { orgId: string; propertyId: string };

/** Campos de tarifa que mandó el hotel (solo esos se escriben). */
export function ratePatch(input: RateRangeInput) {
  const p: Partial<
    Pick<RateInsert, "price_cents" | "extra_adult_cents" | "extra_child_cents">
  > = {};
  if (input.priceCents !== undefined) p.price_cents = input.priceCents;
  if (input.extraAdultCents !== undefined)
    p.extra_adult_cents = input.extraAdultCents;
  if (input.extraChildCents !== undefined)
    p.extra_child_cents = input.extraChildCents;
  return p;
}

/** Campos de restricción que mandó el hotel (solo esos se escriben). */
export function restrictionPatch(input: RateRangeInput) {
  const p: Partial<
    Pick<
      RestrictionInsert,
      | "min_nights"
      | "max_nights"
      | "min_advance_days"
      | "max_advance_days"
      | "closed"
      | "closed_to_arrival"
      | "closed_to_departure"
    >
  > = {};
  if (input.minNights !== undefined) p.min_nights = input.minNights;
  if (input.maxNights !== undefined) p.max_nights = input.maxNights;
  if (input.minAdvanceDays !== undefined)
    p.min_advance_days = input.minAdvanceDays;
  if (input.maxAdvanceDays !== undefined)
    p.max_advance_days = input.maxAdvanceDays;
  if (input.closed !== undefined) p.closed = input.closed;
  if (input.closedToArrival !== undefined)
    p.closed_to_arrival = input.closedToArrival;
  if (input.closedToDeparture !== undefined)
    p.closed_to_departure = input.closedToDeparture;
  return p;
}

/** Filas de tarifas a escribir (una por tipo y fecha). */
/** Si el cambio de restricciones tiene equivalente en Channex (general y de estadía o cierre). */
export function affectsChannex(input: RateRangeInput): boolean {
  if (input.channel) return false;
  return [
    input.minNights,
    input.maxNights,
    input.closed,
    input.closedToArrival,
    input.closedToDeparture,
  ].some((v) => v !== undefined);
}

export function buildRateRows(
  scope: Scope,
  input: RateRangeInput,
  dates: string[],
): RateInsert[] {
  const patch = ratePatch(input);
  if (!Object.keys(patch).length || !input.ratePlanId) return [];
  const planId = input.ratePlanId;
  return input.unitTypeIds.flatMap((unitTypeId) =>
    dates.map(
      (date) =>
        ({
          org_id: scope.orgId,
          property_id: scope.propertyId,
          unit_type_id: unitTypeId,
          rate_plan_id: planId,
          date,
          ...patch,
        }) as RateInsert,
    ),
  );
}

/** Filas de restricciones a escribir (una por tipo y fecha). */
export function buildRestrictionRows(
  scope: Scope,
  input: RateRangeInput,
  dates: string[],
): RestrictionInsert[] {
  const patch = restrictionPatch(input);
  if (!Object.keys(patch).length) return [];
  return input.unitTypeIds.flatMap((unitTypeId) =>
    dates.map((date) => ({
      org_id: scope.orgId,
      property_id: scope.propertyId,
      unit_type_id: unitTypeId,
      rate_plan_id: input.ratePlanId,
      channel: input.channel ?? null,
      date,
      ...patch,
    })),
  );
}

export type RatesError =
  | "rango_invalido"
  | "rango_muy_largo"
  | "sin_dias"
  | "sin_cambios"
  | "falta_plan"
  | "falta_precio"
  | "minima_mayor_que_maxima"
  | "ajuste_invalido"
  | "tipo_invalido"
  | "plan_invalido"
  | "alojamiento_invalido"
  | "sin_permiso"
  | "desconocido";

export const RATES_ERROR_TEXT: Record<RatesError, string> = {
  rango_invalido:
    "La fecha de fin tiene que ser igual o posterior a la de inicio.",
  rango_muy_largo: "El rango no puede pasar de dos años.",
  sin_dias: "Ninguna fecha del rango cae en los días de la semana elegidos.",
  sin_cambios: "No hay nada para guardar: completá al menos un campo.",
  ajuste_invalido: "El ajuste tiene que ser mayor que -100 %.",
  falta_plan: "Para cargar precios elegí un plan de tarifa.",
  falta_precio:
    "Algunas fechas no tienen precio cargado: para cargar adicionales, poné también el precio.",
  minima_mayor_que_maxima:
    "La estadía mínima no puede ser mayor que la máxima.",
  tipo_invalido: "Algún tipo de unidad no es de este alojamiento.",
  plan_invalido: "Ese plan de tarifa no es de este alojamiento.",
  alojamiento_invalido: "No encontré ese alojamiento.",
  sin_permiso: "No tenés permiso para cambiar tarifas de este alojamiento.",
  desconocido: "No se pudo guardar. Probá de nuevo en un rato.",
};

export type RatesResult<T> =
  { ok: true; value: T } | { ok: false; error: RatesError; detail?: string };

/** Validaciones de negocio que no dependen de la base. */
export function validateRange(input: RateRangeInput): RatesError | null {
  const n = nightsBetween(input.from, input.to);
  if (Number.isNaN(n) || n < 0) return "rango_invalido";
  if (n + 1 > MAX_RANGE_DAYS) return "rango_muy_largo";
  if (!expandRange(input.from, input.to, input.weekdays).length)
    return "sin_dias";
  const hasRate = Object.keys(ratePatch(input)).length > 0;
  const hasRestriction = Object.keys(restrictionPatch(input)).length > 0;
  if (!hasRate && !hasRestriction) return "sin_cambios";
  if (hasRate && !input.ratePlanId) return "falta_plan";
  if (
    input.minNights != null &&
    input.maxNights != null &&
    input.minNights > input.maxNights
  )
    return "minima_mayor_que_maxima";
  return null;
}

export type WriteOptions = {
  /** Cliente para encolar ARI (outbox solo lo escribe la clave secreta). Por defecto, `db`. */
  ariDb?: Db;
};

/** Comprueba que el alojamiento, los tipos y el plan existen y son del mismo alojamiento. */
async function checkScope(
  db: Db,
  propertyId: string,
  unitTypeIds: string[],
  ratePlanId: string | null,
): Promise<RatesResult<Scope>> {
  const [prop, types, plan] = await Promise.all([
    db
      .from("properties")
      .select("id, org_id")
      .eq("id", propertyId)
      .maybeSingle(),
    unitTypeIds.length
      ? db
          .from("unit_types")
          .select("id")
          .eq("property_id", propertyId)
          .in("id", unitTypeIds)
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
    ratePlanId
      ? db
          .from("rate_plans")
          .select("id")
          .eq("property_id", propertyId)
          .eq("id", ratePlanId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (!prop.data) return { ok: false, error: "alojamiento_invalido" };
  if (
    !unitTypeIds.length ||
    (types.data ?? []).length !== new Set(unitTypeIds).size
  )
    return { ok: false, error: "tipo_invalido" };
  if (ratePlanId && !plan.data) return { ok: false, error: "plan_invalido" };
  return {
    ok: true,
    value: { orgId: prop.data.org_id, propertyId: prop.data.id },
  };
}

async function upsertChunks<T extends RateInsert | RestrictionInsert>(
  write: (rows: T[]) => PromiseLike<{ error: { message: string } | null }>,
  rows: T[],
): Promise<string | null> {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { error } = await write(rows.slice(i, i + CHUNK));
    if (error) return error.message;
  }
  return null;
}

const PAGE = 1000;

/** Lee todas las páginas (la API corta en 1000 filas por pedido). */
async function fetchAll<T>(
  page: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<{ data: T[]; error: string | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return { data: out, error: error.message };
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return { data: out, error: null };
  }
}

export type RangeSummary = {
  dates: number;
  rateRows: number;
  restrictionRows: number;
};

/**
 * Escribe tarifas y restricciones por rango y días de la semana. Upsert por fecha que solo
 * toca los campos que vinieron. Si se mandan adicionales sin precio, solo se actualizan las
 * fechas que ya tienen precio; si alguna no tiene, no se escribe nada y vuelve `falta_precio`.
 */
export async function applyRateRange(
  db: Db,
  input: RateRangeInput,
  opts: WriteOptions = {},
): Promise<RatesResult<RangeSummary>> {
  const invalid = validateRange(input);
  if (invalid) return { ok: false, error: invalid };
  const scope = await checkScope(
    db,
    input.propertyId,
    input.unitTypeIds,
    input.ratePlanId,
  );
  if (!scope.ok) return scope;
  const dates = expandRange(input.from, input.to, input.weekdays);
  const rateRows = buildRateRows(scope.value, input, dates);
  const restrictionRows = buildRestrictionRows(scope.value, input, dates);

  if (rateRows.length && input.priceCents === undefined) {
    // Adicionales sin precio: tienen que existir todas las filas (price_cents es obligatorio).
    const wanted = new Set(dates);
    const { data: existing, error } = await fetchAll((a, b) =>
      db
        .from("rates")
        .select("unit_type_id, date")
        .eq("property_id", input.propertyId)
        .eq("rate_plan_id", input.ratePlanId!)
        .in("unit_type_id", input.unitTypeIds)
        .gte("date", input.from)
        .lte("date", input.to)
        .order("date")
        .order("unit_type_id")
        .range(a, b),
    );
    if (error) return { ok: false, error: "desconocido", detail: error };
    const found = existing.filter((r) => wanted.has(r.date)).length;
    if (found < rateRows.length) return { ok: false, error: "falta_precio" };
  }

  const rateErr = await upsertChunks(
    (rows) =>
      db
        .from("rates")
        .upsert(rows, { onConflict: "unit_type_id,rate_plan_id,date" }),
    rateRows,
  );
  if (rateErr) return { ok: false, error: "desconocido", detail: rateErr };
  const restrErr = await upsertChunks(
    (rows) =>
      db.from("restrictions").upsert(rows, {
        onConflict: "unit_type_id,rate_plan_id,channel,date",
      }),
    restrictionRows,
  );
  if (restrErr) return { ok: false, error: "desconocido", detail: restrErr };

  // A Channex solo viaja lo que tiene equivalente: precios y restricciones generales de estadía y
  // cierre. Restricciones por canal o de anticipación no cambian nada allá: no se encola.
  if (
    rateRows.length > 0 ||
    (restrictionRows.length > 0 && affectsChannex(input))
  )
    await enqueueAriPush(
      opts.ariDb ?? db,
      scope.value.orgId,
      input.propertyId,
      input.unitTypeIds,
      dates[0]!,
      dates[dates.length - 1]!,
      {
        scope: "rates",
        // Restricción sin plan = vale para todos los planes de esos tipos.
        ratePlanIds: input.ratePlanId ? [input.ratePlanId] : undefined,
        // Con días de la semana elegidos, solo esas fechas.
        dates:
          dates.length < nightsBetween(dates[0]!, dates[dates.length - 1]!) + 1
            ? dates
            : undefined,
      },
    );
  return {
    ok: true,
    value: {
      dates: dates.length,
      rateRows: rateRows.length,
      restrictionRows: restrictionRows.length,
    },
  };
}

export type CopySeasonInput = {
  propertyId: string;
  from: string;
  to: string;
  /** Primer día destino: cada fecha se corre la misma cantidad de días. */
  targetFrom: string;
  /** Ajuste en % para precio y adicionales (puede ser negativo, mayor que -100). */
  ratePct?: number;
  /** Solo estos tipos (por defecto, todos los que tengan datos en el rango). */
  unitTypeIds?: string[];
};

export type CopySummary = {
  offsetDays: number;
  rateRows: number;
  restrictionRows: number;
};

/** Filas de tarifa copiadas: misma clave corrida `offset` días y precios ajustados. */
export function shiftRates(
  rows: {
    org_id: string;
    property_id: string;
    unit_type_id: string;
    rate_plan_id: string;
    date: string;
    price_cents: number;
    extra_adult_cents: number;
    extra_child_cents: number;
    currency: string;
  }[],
  offset: number,
  pct = 0,
): RateInsert[] {
  return rows.map((r) => ({
    org_id: r.org_id,
    property_id: r.property_id,
    unit_type_id: r.unit_type_id,
    rate_plan_id: r.rate_plan_id,
    date: addDays(r.date, offset),
    price_cents: adjustPrice(Number(r.price_cents), pct),
    extra_adult_cents: adjustPrice(Number(r.extra_adult_cents), pct),
    extra_child_cents: adjustPrice(Number(r.extra_child_cents), pct),
    currency: r.currency,
  }));
}

/**
 * Copia tarifas y restricciones de [from, to] a partir de targetFrom (corrimiento fijo en días;
 * para mantener los días de la semana, usá un destino múltiplo de 7, ver sameWeekdayNextYear).
 * Pisa lo que haya en el destino con la misma clave; no borra lo que no está en el origen.
 */
export async function copySeason(
  db: Db,
  input: CopySeasonInput,
  opts: WriteOptions = {},
): Promise<RatesResult<CopySummary>> {
  const n = nightsBetween(input.from, input.to);
  if (Number.isNaN(n) || n < 0) return { ok: false, error: "rango_invalido" };
  if (n + 1 > MAX_RANGE_DAYS) return { ok: false, error: "rango_muy_largo" };
  const offset = nightsBetween(input.from, input.targetFrom);
  if (Number.isNaN(offset) || offset === 0)
    return { ok: false, error: "rango_invalido" };
  const pct = input.ratePct ?? 0;
  if (!Number.isFinite(pct) || pct <= -100)
    return { ok: false, error: "ajuste_invalido" };

  const { data: prop } = await db
    .from("properties")
    .select("id, org_id")
    .eq("id", input.propertyId)
    .maybeSingle();
  if (!prop) return { ok: false, error: "alojamiento_invalido" };

  const types = input.unitTypeIds?.length ? input.unitTypeIds : null;
  const [rates, restr] = await Promise.all([
    fetchAll((a, b) => {
      const q = db
        .from("rates")
        .select(
          "org_id, property_id, unit_type_id, rate_plan_id, date, price_cents, extra_adult_cents, extra_child_cents, currency",
        )
        .eq("property_id", input.propertyId)
        .gte("date", input.from)
        .lte("date", input.to);
      return (types ? q.in("unit_type_id", types) : q).order("id").range(a, b);
    }),
    fetchAll((a, b) => {
      const q = db
        .from("restrictions")
        .select(
          "org_id, property_id, unit_type_id, rate_plan_id, channel, date, min_nights, max_nights, min_advance_days, max_advance_days, closed, closed_to_arrival, closed_to_departure",
        )
        .eq("property_id", input.propertyId)
        .gte("date", input.from)
        .lte("date", input.to);
      return (types ? q.in("unit_type_id", types) : q).order("id").range(a, b);
    }),
  ]);
  if (rates.error || restr.error)
    return {
      ok: false,
      error: "desconocido",
      detail: rates.error ?? restr.error ?? undefined,
    };

  const rateRows = shiftRates(
    (rates.data ?? []).map((r) => ({
      ...r,
      price_cents: Number(r.price_cents),
      extra_adult_cents: Number(r.extra_adult_cents),
      extra_child_cents: Number(r.extra_child_cents),
    })),
    offset,
    pct,
  );
  const restrictionRows: RestrictionInsert[] = (restr.data ?? []).map((r) => ({
    ...r,
    date: addDays(r.date, offset),
  }));

  const rateErr = await upsertChunks(
    (rows) =>
      db
        .from("rates")
        .upsert(rows, { onConflict: "unit_type_id,rate_plan_id,date" }),
    rateRows,
  );
  if (rateErr) return { ok: false, error: "desconocido", detail: rateErr };
  const restrErr = await upsertChunks(
    (rows) =>
      db.from("restrictions").upsert(rows, {
        onConflict: "unit_type_id,rate_plan_id,channel,date",
      }),
    restrictionRows,
  );
  if (restrErr) return { ok: false, error: "desconocido", detail: restrErr };

  const touched = [
    ...new Set([
      ...rateRows.map((r) => r.unit_type_id),
      ...restrictionRows.map((r) => r.unit_type_id),
    ]),
  ];
  if (touched.length)
    await enqueueAriPush(
      opts.ariDb ?? db,
      prop.org_id,
      input.propertyId,
      touched,
      input.targetFrom,
      addDays(input.to, offset),
      // Copia de temporada: todos los planes de esos tipos (las restricciones copiadas pueden valer
      // para todos los planes).
      { scope: "rates" },
    );
  return {
    ok: true,
    value: {
      offsetDays: offset,
      rateRows: rateRows.length,
      restrictionRows: restrictionRows.length,
    },
  };
}

/** Sube un porcentaje el precio ya cargado de cada noche, en todos los planes. Nunca lo baja. */
export async function raiseRates(
  db: Db,
  input: {
    propertyId: string;
    unitTypeId: string;
    from: string;
    to: string;
    pct: number;
  },
  opts: WriteOptions = {},
): Promise<RatesResult<{ rateRows: number }>> {
  if (!Number.isFinite(input.pct) || input.pct <= 0 || input.pct > 30)
    return { ok: false, error: "ajuste_invalido" };
  const scope = await checkScope(
    db,
    input.propertyId,
    [input.unitTypeId],
    null,
  );
  if (!scope.ok) return scope;
  const { data, error } = await fetchAll((a, b) =>
    db
      .from("rates")
      .select(
        "org_id, property_id, unit_type_id, rate_plan_id, date, price_cents, extra_adult_cents, extra_child_cents, currency",
      )
      .eq("property_id", input.propertyId)
      .eq("unit_type_id", input.unitTypeId)
      .gte("date", input.from)
      .lte("date", input.to)
      .gt("price_cents", 0)
      .order("id")
      .range(a, b),
  );
  if (error) return { ok: false, error: "desconocido", detail: error };
  if (!data.length) return { ok: false, error: "falta_precio" };
  const rows: RateInsert[] = data.map((r) => ({
    ...r,
    price_cents: adjustPrice(Number(r.price_cents), input.pct),
    extra_adult_cents: Number(r.extra_adult_cents),
    extra_child_cents: Number(r.extra_child_cents),
  }));
  const failed = await upsertChunks(
    (chunk) =>
      db
        .from("rates")
        .upsert(chunk, { onConflict: "unit_type_id,rate_plan_id,date" }),
    rows,
  );
  if (failed) return { ok: false, error: "desconocido", detail: failed };
  await enqueueAriPush(
    opts.ariDb ?? db,
    scope.value.orgId,
    input.propertyId,
    [input.unitTypeId],
    input.from,
    input.to,
    { scope: "rates" },
  );
  return { ok: true, value: { rateRows: rows.length } };
}
