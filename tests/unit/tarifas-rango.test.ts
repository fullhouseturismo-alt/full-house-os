// Tarifas y restricciones por rango (día 7): partes puras de src/domain/pms/rates.ts.
import { describe, expect, it } from "vitest";
import {
  adjustPrice,
  buildRateRows,
  buildRestrictionRows,
  expandRange,
  restrictionPatch,
  sameWeekdayNextYear,
  shiftRates,
  validateRange,
  weekdayOf,
  type RateRangeInput,
} from "@/domain/pms/rates";

const scope = { orgId: "org", propertyId: "prop" };
const base: RateRangeInput = {
  propertyId: "prop",
  unitTypeIds: ["a", "b"],
  ratePlanId: "plan",
  from: "2027-01-01",
  to: "2027-01-31",
  weekdays: [],
};

describe("expandRange", () => {
  it("incluye las dos puntas y cruza meses", () => {
    expect(expandRange("2027-01-30", "2027-02-02")).toEqual([
      "2027-01-30",
      "2027-01-31",
      "2027-02-01",
      "2027-02-02",
    ]);
  });

  it("filtra por días de la semana (viernes y sábados de enero 2027: 10)", () => {
    expect(weekdayOf("2027-01-01")).toBe(5); // viernes
    const d = expandRange("2027-01-01", "2027-01-31", [5, 6]);
    expect(d).toHaveLength(10);
    expect(d.slice(0, 3)).toEqual(["2027-01-01", "2027-01-02", "2027-01-08"]);
  });

  it("año bisiesto: febrero 2028 tiene 29 días", () => {
    expect(expandRange("2028-02-01", "2028-02-29")).toHaveLength(29);
    expect(expandRange("2027-02-01", "2027-02-28")).toHaveLength(28);
  });

  it("rango al revés devuelve vacío", () => {
    expect(expandRange("2027-02-01", "2027-01-01")).toEqual([]);
  });
});

describe("validateRange", () => {
  it("errores de negocio", () => {
    expect(validateRange({ ...base, to: "2026-12-31", priceCents: 1 })).toBe(
      "rango_invalido",
    );
    expect(validateRange({ ...base, to: "2029-02-01", priceCents: 1 })).toBe(
      "rango_muy_largo",
    );
    expect(validateRange(base)).toBe("sin_cambios");
    expect(validateRange({ ...base, ratePlanId: null, priceCents: 1 })).toBe(
      "falta_plan",
    );
    expect(validateRange({ ...base, minNights: 5, maxNights: 3 })).toBe(
      "minima_mayor_que_maxima",
    );
    expect(
      validateRange({
        ...base,
        from: "2027-01-04",
        to: "2027-01-05",
        weekdays: [0],
        closed: true,
      }),
    ).toBe("sin_dias");
    expect(
      validateRange({ ...base, ratePlanId: null, closed: true }),
    ).toBeNull();
  });
});

describe("filas a escribir", () => {
  it("tarifas: una por tipo y fecha, solo con los campos mandados", () => {
    const rows = buildRateRows(scope, { ...base, priceCents: 9_000_000 }, [
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({
      org_id: "org",
      property_id: "prop",
      unit_type_id: "a",
      rate_plan_id: "plan",
      date: "2027-01-01",
      price_cents: 9_000_000,
    });
  });

  it("sin campos de tarifa no hay filas de tarifa", () => {
    expect(
      buildRateRows(scope, { ...base, closed: true }, ["2027-01-01"]),
    ).toEqual([]);
  });

  it("restricciones: undefined no se toca, null borra, canal y plan opcionales", () => {
    expect(
      restrictionPatch({ ...base, minNights: null, closedToArrival: true }),
    ).toEqual({
      min_nights: null,
      closed_to_arrival: true,
    });
    const rows = buildRestrictionRows(
      scope,
      {
        ...base,
        unitTypeIds: ["a"],
        ratePlanId: null,
        channel: "booking",
        minNights: 3,
      },
      ["2027-01-01"],
    );
    expect(rows).toEqual([
      {
        org_id: "org",
        property_id: "prop",
        unit_type_id: "a",
        rate_plan_id: null,
        channel: "booking",
        date: "2027-01-01",
        min_nights: 3,
      },
    ]);
  });
});

describe("copia de temporada", () => {
  it("ajuste en % redondeado a pesos, mitades para arriba", () => {
    // 85.000 + 10 % = 93.500
    expect(adjustPrice(8_500_000, 10)).toBe(9_350_000);
    // 85.050 + 7 % = 91.003,50 -> 91.004
    expect(adjustPrice(8_505_000, 7)).toBe(9_100_400);
    // El hotel puede bajar su propio tarifario: 100.000 - 15 % = 85.000
    expect(adjustPrice(10_000_000, -15)).toBe(8_500_000);
    expect(adjustPrice(12_345, 0)).toBe(12_345);
  });

  it("mismo día de la semana un año después", () => {
    expect(sameWeekdayNextYear("2027-01-01")).toBe("2027-12-31"); // viernes -> viernes
    expect(weekdayOf(sameWeekdayNextYear("2027-07-10"))).toBe(
      weekdayOf("2027-07-10"),
    );
  });

  it("corre las fechas (cruzando el 29/2) y ajusta precio y adicionales", () => {
    const rows = shiftRates(
      [
        {
          org_id: "org",
          property_id: "prop",
          unit_type_id: "a",
          rate_plan_id: "plan",
          date: "2027-02-28",
          price_cents: 10_000_000,
          extra_adult_cents: 2_000_000,
          extra_child_cents: 1_000_000,
          currency: "ARS",
        },
      ],
      364,
      10,
    );
    expect(rows[0]).toMatchObject({
      date: "2028-02-27",
      price_cents: 11_000_000,
      extra_adult_cents: 2_200_000,
      extra_child_cents: 1_100_000,
    });
  });
});
