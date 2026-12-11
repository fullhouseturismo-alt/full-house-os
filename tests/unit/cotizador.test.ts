import { describe, expect, it } from "vitest";
import {
  depositCents,
  evaluateStay,
  nearestAlternatives,
  priceStay,
  stayNights,
  type StayData,
} from "@/domain/booking/stay";

const ARROYO = "arroyo";
const FAMILIAR = "familiar";
const PLAN = "estandar";

/** Del 1 al 20 de enero de 2027: Arroyo con 1 unidad, Familiar con 2. */
function data(over: Partial<StayData> = {}): StayData {
  const days = Array.from(
    { length: 20 },
    (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`,
  );
  return {
    unitTypes: [
      {
        id: ARROYO,
        name: "Cabaña Arroyo",
        maxAdults: 2,
        maxChildren: 1,
        maxOccupancy: 3,
      },
      {
        id: FAMILIAR,
        name: "Cabaña Familiar",
        maxAdults: 4,
        maxChildren: 2,
        maxOccupancy: 5,
      },
    ],
    nights: days.flatMap((d) => [
      { unitTypeId: ARROYO, night: d, available: 1, verified: true },
      { unitTypeId: FAMILIAR, night: d, available: 2, verified: true },
    ]),
    restrictions: [],
    rates: days.flatMap((d) => [
      {
        unitTypeId: ARROYO,
        ratePlanId: PLAN,
        date: d,
        priceCents: 10_000_000,
        extraAdultCents: 0,
        extraChildCents: 1_000_000,
      },
      {
        unitTypeId: FAMILIAR,
        ratePlanId: PLAN,
        date: d,
        priceCents: 15_000_000,
        extraAdultCents: 2_000_000,
        extraChildCents: 1_000_000,
      },
    ]),
    ...over,
  };
}

const req = {
  checkIn: "2027-01-09",
  checkOut: "2027-01-12",
  adults: 2,
  children: 0,
};

describe("evaluateStay", () => {
  it("con lugar: ofrece los dos tipos con noches y verificación", () => {
    const opts = evaluateStay(data(), req);
    expect(
      opts.map((o) => [o.name, o.ok, o.nights, o.unitsFree, o.verified]),
    ).toEqual([
      ["Cabaña Arroyo", true, 3, 1, true],
      ["Cabaña Familiar", true, 3, 2, true],
    ]);
  });

  it("sin lugar una sola noche alcanza para no ofrecerla", () => {
    const d = data();
    d.nights = d.nights.map((n) =>
      n.unitTypeId === ARROYO && n.night === "2027-01-10"
        ? { ...n, available: 0 }
        : n,
    );
    expect(evaluateStay(d, req)[0]).toMatchObject({
      ok: false,
      reason: "sold_out",
    });
  });

  it("estadía mínima según el día de llegada", () => {
    const d = data({
      restrictions: [
        {
          unitTypeId: ARROYO,
          ratePlanId: PLAN,
          date: "2027-01-09",
          closed: false,
          closedToArrival: false,
          closedToDeparture: false,
          minNights: 4,
          maxNights: null,
        },
      ],
    });
    expect(evaluateStay(d, req)[0]).toMatchObject({
      ok: false,
      reason: "min_nights",
      minNights: 4,
    });
  });

  it("capacidad: dos adultos y dos chicos no entran en la Arroyo pero sí en la Familiar", () => {
    const opts = evaluateStay(data(), {
      ...req,
      children: 2,
      childrenAges: [6, 9],
    });
    expect(opts[0]).toMatchObject({ ok: false, reason: "capacity" });
    expect(opts[1]).toMatchObject({ ok: true });
  });

  it("disponibilidad no verificada se informa (el vendedor no confirma lugar)", () => {
    const d = data();
    d.nights = d.nights.map((n) => ({ ...n, verified: false }));
    expect(evaluateStay(d, req).every((o) => o.ok && !o.verified)).toBe(true);
  });

  it("cerrado a la llegada y días cerrados", () => {
    const cta = data({
      restrictions: [
        {
          unitTypeId: FAMILIAR,
          ratePlanId: PLAN,
          date: "2027-01-09",
          closed: false,
          closedToArrival: true,
          closedToDeparture: false,
          minNights: null,
          maxNights: null,
        },
      ],
    });
    expect(evaluateStay(cta, req)[1]).toMatchObject({
      ok: false,
      reason: "closed_to_arrival",
    });
    const closed = data({
      restrictions: [
        {
          unitTypeId: FAMILIAR,
          ratePlanId: PLAN,
          date: "2027-01-11",
          closed: true,
          closedToArrival: false,
          closedToDeparture: false,
          minNights: null,
          maxNights: null,
        },
      ],
    });
    expect(evaluateStay(closed, req)[1]).toMatchObject({
      ok: false,
      reason: "closed",
    });
  });

  it("sin tarifa cargada no se vende", () => {
    const d = data();
    d.rates = d.rates.filter(
      (r) => !(r.unitTypeId === ARROYO && r.date === "2027-01-11"),
    );
    expect(evaluateStay(d, req)[0]).toMatchObject({
      ok: false,
      reason: "no_rate",
    });
  });
});

describe("priceStay", () => {
  it("suma noche por noche, cobra adulto extra y chicos desde 3 años", () => {
    const p = priceStay(data(), FAMILIAR, PLAN, {
      ...req,
      adults: 3,
      children: 2,
      childrenAges: [2, 6],
    });
    // $ 150.000 + 20.000 (adulto extra) + 10.000 (el de 6; el de 2 no paga) = $ 180.000 por noche, 3 noches
    expect(p?.nightly).toHaveLength(3);
    expect(p?.totalCents).toBe(3 * 18_000_000);
  });

  it("sin edades cobra a todos los chicos", () => {
    expect(
      priceStay(data(), ARROYO, PLAN, { ...req, children: 1 })?.totalCents,
    ).toBe(3 * 11_000_000);
  });

  it("seña redondeada a pesos", () => {
    expect(depositCents(30_000_050, 30)).toBe(9_000_000);
  });
});

describe("nearestAlternatives", () => {
  it("busca las fechas libres más cercanas (por distancia) con las mismas noches", () => {
    const d = data();
    // La Arroyo está ocupada del 8 al 12; la Familiar no existe en este caso.
    d.unitTypes = d.unitTypes.slice(0, 1);
    d.nights = d.nights.map((n) =>
      n.night >= "2027-01-08" && n.night <= "2027-01-12"
        ? { ...n, available: 0 }
        : n,
    );
    const alts = nearestAlternatives(d, req, "2027-01-01", 14, 3);
    expect(alts.map((a) => `${a.checkIn}/${a.checkOut}`)).toEqual(["2027-01-05/2027-01-08", "2027-01-13/2027-01-16", "2027-01-14/2027-01-17"]);
  });

  it("no propone fechas pasadas", () => {
    const d = data();
    d.nights = d.nights.map((n) =>
      n.night <= "2027-01-12" ? { ...n, available: 0 } : n,
    );
    const alts = nearestAlternatives(d, req, "2027-01-09");
    expect(alts.every((a) => a.checkIn >= "2027-01-09")).toBe(true);
    expect(stayNights(alts[0]!.checkIn, alts[0]!.checkOut)).toHaveLength(3);
  });
});
