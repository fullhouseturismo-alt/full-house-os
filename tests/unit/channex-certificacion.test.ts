// Pruebas 2 a 10 de la certificación de Channex (docs.channex.io, "PMS Certification Tests"), con
// las fechas y valores de la guía en 2027. Cada cambio entra como lo encola el PMS (el editor de
// tarifas encola scope "rates" con su tipo y plan; los bloqueos, scope "availability") y se arma
// el envío con buildAriCalls, igual que dispatchAriOutbox: se verifica cuántos pedidos salen y las
// celdas exactas de cada uno. Nada sale a la red.
import { describe, expect, it } from "vitest";
import {
  addDays,
  buildAriCalls,
  datesBetween,
  segmentFromPayload,
  segmentsSpan,
  type AriSegment,
  type AvailabilityRow,
  type RatePlanTarget,
  type RateRow,
  type RestrictionRow,
} from "@/domain/channels/channex-ari";

const P = "prop-ext";
const TWIN = "twin";
const DOUBLE = "double";
const BAR = "bar";
const BB = "bb";
const RP: Record<string, string> = {
  [`${TWIN}|${BAR}`]: "rp-twin-bar",
  [`${TWIN}|${BB}`]: "rp-twin-bb",
  [`${DOUBLE}|${BAR}`]: "rp-double-bar",
  [`${DOUBLE}|${BB}`]: "rp-double-bb",
};
const roomTypeByUnitType = new Map([
  [TWIN, "rt-twin"],
  [DOUBLE, "rt-double"],
]);
// Como los crea el aprovisionamiento: por persona, una opción por adulto (Twin y Double: 2).
const targets: RatePlanTarget[] = Object.entries(RP).map(([k, externalId]) => {
  const [unitTypeId, ratePlanId] = k.split("|");
  return {
    unitTypeId,
    ratePlanId,
    externalId,
    sellMode: "per_person",
    occupancies: [1, 2],
  };
});

/** Estado de la base: BAR 100 y B&B 120 todo el año; Twin con 8 unidades y Double con 5. */
function baseState() {
  const days = datesBetween("2027-01-01", "2027-12-31");
  const rates = new Map<string, RateRow>();
  for (const t of [TWIN, DOUBLE])
    for (const [p, price] of [
      [BAR, 100_00],
      [BB, 120_00],
    ] as const)
      for (const date of days)
        rates.set(`${t}|${p}|${date}`, {
          unit_type_id: t,
          rate_plan_id: p,
          date,
          price_cents: price,
          extra_adult_cents: 0,
        });
  const availability = new Map<string, AvailabilityRow>();
  for (const [t, n] of [
    [TWIN, 8],
    [DOUBLE, 5],
  ] as const)
    for (const night of days)
      availability.set(`${t}|${night}`, {
        unit_type_id: t,
        night,
        available: n,
      });
  return {
    rates,
    restrictions: [] as RestrictionRow[],
    availability,
    segments: [] as AriSegment[],
  };
}
type State = ReturnType<typeof baseState>;

type RateEdit = {
  type: string;
  plan: string;
  from: string;
  to: string;
  price?: number;
  minNights?: number;
  maxNights?: number;
  closed?: boolean;
  cta?: boolean;
  ctd?: boolean;
};

/** Lo que hace applyRateRange: escribe y encola { scope: "rates", tipo, plan, rango }. */
function editRates(s: State, e: RateEdit) {
  for (const date of datesBetween(e.from, e.to)) {
    if (e.price !== undefined)
      s.rates.get(`${e.type}|${e.plan}|${date}`)!.price_cents = e.price;
    if (
      [e.minNights, e.maxNights, e.closed, e.cta, e.ctd].some(
        (v) => v !== undefined,
      )
    )
      s.restrictions.push({
        unit_type_id: e.type,
        rate_plan_id: e.plan,
        channel: null,
        date,
        min_nights: e.minNights ?? null,
        max_nights: e.maxNights ?? null,
        closed: e.closed ?? false,
        closed_to_arrival: e.cta ?? false,
        closed_to_departure: e.ctd ?? false,
      });
  }
  s.segments.push(
    segmentFromPayload({
      unit_type_ids: [e.type],
      rate_plan_ids: [e.plan],
      from: e.from,
      to: e.to,
      scope: "rates",
    }),
  );
}

/** Lo que hace un bloqueo: deja esas noches con `available` libres y encola disponibilidad. */
function setAvailability(
  s: State,
  type: string,
  from: string,
  to: string,
  available: number,
) {
  for (const night of datesBetween(from, to))
    s.availability.get(`${type}|${night}`)!.available = available;
  s.segments.push(
    segmentFromPayload({
      unit_type_ids: [type],
      from,
      to,
      scope: "availability",
    }),
  );
}

function dispatch(s: State) {
  const span = segmentsSpan(s.segments)!;
  return buildAriCalls({
    externalPropertyId: P,
    segments: s.segments,
    roomTypeByUnitType,
    targets,
    availability: [...s.availability.values()],
    buffers: [],
    rates: [...s.rates.values()],
    restrictions: s.restrictions,
    from: span.from,
    to: span.to,
  });
}

const when = (from: string, to: string) =>
  from === to ? { date: from } : { date_from: from, date_to: to };
const rate = (
  type: string,
  plan: string,
  from: string,
  to: string,
  price: string,
  r: Partial<{
    min: number;
    max: number;
    cta: boolean;
    ctd: boolean;
    stop: boolean;
  }> = {},
) => ({
  property_id: P,
  rate_plan_id: RP[`${type}|${plan}`],
  ...when(from, to),
  rates: [
    { occupancy: 1, rate: price },
    { occupancy: 2, rate: price },
  ],
  min_stay_arrival: r.min ?? 1,
  max_stay: r.max ?? 0,
  closed_to_arrival: r.cta ?? false,
  closed_to_departure: r.ctd ?? false,
  stop_sell: r.stop ?? false,
});
const avail = (type: string, from: string, to: string, n: number) => ({
  property_id: P,
  room_type_id: roomTypeByUnitType.get(type),
  ...when(from, to),
  availability: n,
});

describe("certificación de Channex: tarifas y restricciones (1 pedido a /restrictions, nada a /availability)", () => {
  it("2: un día, una tarifa (Twin BAR 22/11/2027 = 333)", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-22",
      to: "2027-11-22",
      price: 333_00,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-22", "2027-11-22", "333.00"),
    ]);
  });

  it("3: un día en varias tarifas, todo en un pedido y sin tocar las otras tarifas", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-21",
      to: "2027-11-21",
      price: 333_00,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BAR,
      from: "2027-11-25",
      to: "2027-11-25",
      price: 444_00,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BB,
      from: "2027-11-29",
      to: "2027-11-29",
      price: 456_23,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-21", "2027-11-21", "333.00"),
      rate(DOUBLE, BAR, "2027-11-25", "2027-11-25", "444.00"),
      rate(DOUBLE, BB, "2027-11-29", "2027-11-29", "456.23"),
    ]);
  });

  it("4: varias fechas en varias tarifas, en rangos", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-01",
      to: "2027-11-10",
      price: 241_00,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BAR,
      from: "2027-11-10",
      to: "2027-11-16",
      price: 312_66,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BB,
      from: "2027-11-01",
      to: "2027-11-20",
      price: 111_00,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-01", "2027-11-10", "241.00"),
      rate(DOUBLE, BAR, "2027-11-10", "2027-11-16", "312.66"),
      rate(DOUBLE, BB, "2027-11-01", "2027-11-20", "111.00"),
    ]);
  });

  it("5: estadía mínima", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-23",
      to: "2027-11-23",
      minNights: 3,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BAR,
      from: "2027-11-25",
      to: "2027-11-25",
      minNights: 2,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BB,
      from: "2027-11-15",
      to: "2027-11-15",
      minNights: 5,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-23", "2027-11-23", "100.00", { min: 3 }),
      rate(DOUBLE, BAR, "2027-11-25", "2027-11-25", "100.00", { min: 2 }),
      rate(DOUBLE, BB, "2027-11-15", "2027-11-15", "120.00", { min: 5 }),
    ]);
  });

  it("6: cierre de venta (stop sell)", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-14",
      to: "2027-11-14",
      closed: true,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BAR,
      from: "2027-11-16",
      to: "2027-11-16",
      closed: true,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BB,
      from: "2027-11-20",
      to: "2027-11-20",
      closed: true,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-14", "2027-11-14", "100.00", { stop: true }),
      rate(DOUBLE, BAR, "2027-11-16", "2027-11-16", "100.00", { stop: true }),
      rate(DOUBLE, BB, "2027-11-20", "2027-11-20", "120.00", { stop: true }),
    ]);
  });

  it("7: varias restricciones juntas", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-01",
      to: "2027-11-10",
      cta: true,
      ctd: false,
      maxNights: 4,
      minNights: 1,
    });
    editRates(s, {
      type: TWIN,
      plan: BB,
      from: "2027-11-12",
      to: "2027-11-16",
      cta: false,
      ctd: true,
      minNights: 6,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BAR,
      from: "2027-11-10",
      to: "2027-11-16",
      cta: true,
      minNights: 2,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BB,
      from: "2027-11-01",
      to: "2027-11-20",
      minNights: 10,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-01", "2027-11-10", "100.00", {
        cta: true,
        max: 4,
        min: 1,
      }),
      rate(TWIN, BB, "2027-11-12", "2027-11-16", "120.00", {
        ctd: true,
        min: 6,
      }),
      rate(DOUBLE, BAR, "2027-11-10", "2027-11-16", "100.00", {
        cta: true,
        min: 2,
      }),
      rate(DOUBLE, BB, "2027-11-01", "2027-11-20", "120.00", { min: 10 }),
    ]);
  });

  it("8: medio año de tarifa y estadía mínima", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-05-01",
      to: "2027-12-01",
      price: 432_00,
      cta: false,
      ctd: false,
      minNights: 2,
    });
    editRates(s, {
      type: DOUBLE,
      plan: BAR,
      from: "2027-05-01",
      to: "2027-12-01",
      price: 342_00,
      cta: false,
      ctd: false,
      minNights: 3,
    });
    const calls = dispatch(s);
    expect(calls.availability).toEqual([]);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-05-01", "2027-12-01", "432.00", { min: 2 }),
      rate(DOUBLE, BAR, "2027-05-01", "2027-12-01", "342.00", { min: 3 }),
    ]);
  });
});

describe("certificación de Channex: disponibilidad (1 pedido a /availability, nada a /restrictions)", () => {
  it("9: un día por tipo (Twin 21/11 = 7, Double 25/11 = 0)", () => {
    const s = baseState();
    setAvailability(s, TWIN, "2027-11-21", "2027-11-21", 7);
    setAvailability(s, DOUBLE, "2027-11-25", "2027-11-25", 0);
    const calls = dispatch(s);
    expect(calls.restrictions).toEqual([]);
    expect(calls.availability).toEqual([
      avail(TWIN, "2027-11-21", "2027-11-21", 7),
      avail(DOUBLE, "2027-11-25", "2027-11-25", 0),
    ]);
  });

  it("10: varios días por tipo (Twin 10 a 16/11 = 3, Double 17 a 24/11 = 4)", () => {
    const s = baseState();
    setAvailability(s, TWIN, "2027-11-10", "2027-11-16", 3);
    setAvailability(s, DOUBLE, "2027-11-17", "2027-11-24", 4);
    const calls = dispatch(s);
    expect(calls.restrictions).toEqual([]);
    expect(calls.availability).toEqual([
      avail(TWIN, "2027-11-10", "2027-11-16", 3),
      avail(DOUBLE, "2027-11-17", "2027-11-24", 4),
    ]);
  });
});

describe("solo cambios (prueba 13)", () => {
  it("un cambio de tarifa y un bloqueo juntos: cada pedido lleva solo sus celdas", () => {
    const s = baseState();
    editRates(s, {
      type: TWIN,
      plan: BAR,
      from: "2027-11-21",
      to: "2027-11-21",
      price: 333_00,
    });
    setAvailability(s, DOUBLE, "2027-11-25", "2027-11-26", 2);
    const calls = dispatch(s);
    expect(calls.restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-21", "2027-11-21", "333.00"),
    ]);
    expect(calls.availability).toEqual([
      avail(DOUBLE, "2027-11-25", "2027-11-26", 2),
    ]);
  });

  it("restricción sin plan: va a todos los planes de ese tipo y nada más", () => {
    const s = baseState();
    s.restrictions.push({
      unit_type_id: TWIN,
      rate_plan_id: null,
      channel: null,
      date: "2027-11-02",
      min_nights: 4,
      max_nights: null,
      closed: false,
      closed_to_arrival: false,
      closed_to_departure: false,
    });
    s.segments.push(
      segmentFromPayload({
        unit_type_ids: [TWIN],
        from: "2027-11-02",
        to: "2027-11-02",
        scope: "rates",
      }),
    );
    expect(dispatch(s)).toEqual({
      availability: [],
      restrictions: [
        rate(TWIN, BAR, "2027-11-02", "2027-11-02", "100.00", { min: 4 }),
        rate(TWIN, BB, "2027-11-02", "2027-11-02", "120.00", { min: 4 }),
      ],
    });
  });

  it("días de la semana sueltos: solo esas fechas", () => {
    const s = baseState();
    const dates = ["2027-11-06", "2027-11-07", "2027-11-13", "2027-11-14"];
    for (const d of dates)
      s.rates.get(`${TWIN}|${BAR}|${d}`)!.price_cents = 150_00;
    s.segments.push(
      segmentFromPayload({
        unit_type_ids: [TWIN],
        rate_plan_ids: [BAR],
        from: dates[0],
        to: dates[3],
        dates,
        scope: "rates",
      }),
    );
    expect(dispatch(s).restrictions).toEqual([
      rate(TWIN, BAR, "2027-11-06", "2027-11-07", "150.00"),
      rate(TWIN, BAR, "2027-11-13", "2027-11-14", "150.00"),
    ]);
  });

  it("un pedido viejo sin scope manda las dos cosas (compatibilidad)", () => {
    const s = baseState();
    s.segments.push(
      segmentFromPayload({
        unit_type_ids: [TWIN],
        from: "2027-11-02",
        to: addDays("2027-11-02", 0),
      }),
    );
    const calls = dispatch(s);
    expect(calls.availability).toEqual([
      avail(TWIN, "2027-11-02", "2027-11-02", 8),
    ]);
    expect(calls.restrictions).toHaveLength(2);
  });
});

describe("lectura por páginas (Supabase corta en 1000 filas)", () => {
  it("junta todas las páginas hasta la última incompleta", async () => {
    const { fetchAllPages } = await import("@/domain/channels/channex-push");
    const rows = Array.from({ length: 2345 }, (_, i) => i);
    const pedidos: Array<[number, number]> = [];
    const out = await fetchAllPages(async (a, b) => {
      pedidos.push([a, b]);
      return { data: rows.slice(a, b + 1), error: null };
    });
    expect(out.data).toHaveLength(2345);
    expect(out.data.at(-1)).toBe(2344);
    expect(pedidos).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("con exactamente 1000 filas pide una página más y corta", async () => {
    const { fetchAllPages } = await import("@/domain/channels/channex-push");
    const rows = Array.from({ length: 1000 }, (_, i) => i);
    const out = await fetchAllPages(async (a, b) => ({
      data: rows.slice(a, b + 1),
      error: null,
    }));
    expect(out.data).toHaveLength(1000);
  });

  it("devuelve el error si una página falla", async () => {
    const { fetchAllPages } = await import("@/domain/channels/channex-push");
    const out = await fetchAllPages(async () => ({
      data: null,
      error: new Error("caída"),
    }));
    expect(out.error).toBeInstanceOf(Error);
  });
});

describe("texto de error de una lectura por páginas", () => {
  it("toma el mensaje de un error de Supabase, de un Error o de cualquier valor", async () => {
    const { errorText } = await import("@/lib/supabase/pages");
    expect(errorText({ message: "fila inválida", code: "22P02" })).toBe(
      "fila inválida",
    );
    expect(errorText(new Error("caída"))).toBe("caída");
    expect(errorText("timeout")).toBe("timeout");
  });
});
