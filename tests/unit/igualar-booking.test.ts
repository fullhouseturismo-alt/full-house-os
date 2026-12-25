// Igualar a Booking: el límite, la comparación de la captura con lo cotizado y las fechas repetidas.
import { describe, expect, it } from "vitest";
import { lastImages } from "@/ai/seller/capture";
import { quoteStay, withMatchedTotal } from "@/domain/booking/quote";
import {
  cheaperDates,
  checkCapture,
  decideMatch,
  matchLimitCents,
  sameUnit,
  type Capture,
} from "@/domain/sales/price-match";

const NORMAL = 258_000_00;
const fees = { bookingPct: 20, mpPct: 4 };
const decide = (bookingCents: number, o: object = {}) =>
  decideMatch({ normalCents: NORMAL, bookingCents, rule: "match", fees, ...o });

describe("límite", () => {
  it("precio normal × (1 − Booking) ÷ (1 − Mercado Pago)", () => {
    expect(matchLimitCents(NORMAL, fees)).toBe(215_000_00);
    // 258.000 × 0,825 ÷ 0,9345 = 227.768,860...: se redondea hacia arriba.
    expect(matchLimitCents(NORMAL, { bookingPct: 17.5, mpPct: 6.55 })).toBe(
      227_768_87,
    );
  });
  it("por encima y justo en el límite iguala; un centavo menos, no", () => {
    expect(decide(235_000_00)).toBe("matched");
    expect(decide(215_000_00)).toBe("matched");
    expect(decide(214_999_99)).toBe("below_limit");
  });
  it("en el límite el hotel recibe lo mismo que por Booking", () => {
    for (const f of [
      fees,
      { bookingPct: 17.5, mpPct: 6.55 },
      { bookingPct: 15, mpPct: 0 },
    ]) {
      const limit = matchLimitCents(NORMAL, f);
      const direct = limit * (1 - f.mpPct / 100);
      expect(direct).toBeGreaterThanOrEqual(
        NORMAL * (1 - f.bookingPct / 100) - 0.001,
      );
      expect(decide(limit, { fees: f })).toBe("matched");
      expect(decide(limit - 1, { fees: f })).toBe("below_limit");
    }
  });
  it("sin alguna comisión, con la opción de derivar o si no es más barato, no iguala", () => {
    expect(decide(235_000_00, { fees: { bookingPct: null, mpPct: 4 } })).toBe(
      "no_fees",
    );
    expect(decide(235_000_00, { fees: { bookingPct: 20, mpPct: null } })).toBe(
      "no_fees",
    );
    // Cero es un dato cargado, no un vacío.
    expect(decide(235_000_00, { fees: { bookingPct: 20, mpPct: 0 } })).toBe(
      "matched",
    );
    expect(decide(235_000_00, { rule: "derive" })).toBe("rule");
    expect(decide(NORMAL)).toBe("not_cheaper");
    expect(decide(NORMAL + 1)).toBe("not_cheaper");
  });
  it("si Mercado Pago cobra más que Booking no hay nada para igualar", () => {
    expect(decide(NORMAL - 1, { fees: { bookingPct: 5, mpPct: 10 } })).toBe(
      "below_limit",
    );
  });
});

const quote = {
  unitType: "Cabaña Arroyo",
  checkIn: "2027-03-09",
  checkOut: "2027-03-12",
  adults: 2,
  children: 0,
  currency: "ARS" as const,
};
const hotel = {
  name: "Complejo Sierras Demo",
  units: ["Cabaña Arroyo", "Cabaña Bosque", "Cabaña Arroyo Grande"],
};
const good: Capture = {
  kind: "stay_price",
  portal: "booking",
  hotel: "Complejo Sierras Demo",
  unit: "Cabaña Arroyo",
  check_in: "09/03/2027",
  check_out: "12/03",
  adults: 2,
  children: null,
  people: null,
  currency: "ARS",
  total: 235_000,
  refundable: "no",
};
const check = (over: Partial<Capture>, q: object = {}) =>
  checkCapture({ ...good, ...over }, { ...quote, ...q }, hotel);

describe("captura contra lo cotizado", () => {
  it("coincide", () => {
    expect(check({})).toEqual({
      ok: true,
      cents: 235_000_00,
      refundable: false,
    });
    expect(
      check({
        adults: null,
        people: 2,
        refundable: "unknown",
        hotel: null,
        portal: "unknown",
      }),
    ).toMatchObject({ ok: true, refundable: null });
    expect(check({ adults: 2, children: 1 }, { children: 1 })).toMatchObject({
      ok: true,
    });
  });
  it.each<[string, Partial<Capture>, string]>([
    ["otras fechas", { check_out: "13/03/2027" }, "otras fechas"],
    ["otro año", { check_in: "09/03/2028" }, "otras fechas"],
    ["otra unidad", { unit: "Cabaña Bosque" }, "otra unidad"],
    ["unidad parecida", { unit: "Cabaña Arroyo Grande" }, "otra unidad"],
    ["otras personas", { adults: 3 }, "otra cantidad"],
    ["un chico que no se cotizó", { children: 1 }, "otra cantidad"],
    ["otro portal", { portal: "other" }, "no es de Booking"],
    ["otro hotel", { hotel: "Cabañas del Lago" }, "otro alojamiento"],
    ["dólares", { currency: "USD" }, "otra moneda"],
  ])("no coincide: %s", (_n, over, text) => {
    const r = check(over);
    expect(r).toMatchObject({ ok: false, reason: "mismatch" });
    expect(r.ok ? "" : r.detail).toContain(text);
  });
  it.each<[string, Partial<Capture>]>([
    ["sin fechas", { check_in: null }],
    ["fecha rara", { check_in: "marzo" }],
    ["sin unidad", { unit: null }],
    ["sin personas", { adults: null }],
    ["sin total", { total: null }],
    ["total en cero", { total: 0 }],
    ["sin moneda", { currency: null }],
  ])("no se lee: %s", (_n, over) => {
    expect(check(over)).toMatchObject({ ok: false, reason: "unreadable" });
  });
  it("reconoce la unidad aunque Booking le agregue palabras", () => {
    expect(
      sameUnit("Cabaña con jacuzzi, Arroyo", "Cabaña Arroyo", hotel.units),
    ).toBe(true);
    expect(sameUnit("CABANA ARROYO", "Cabaña Arroyo", hotel.units)).toBe(true);
    expect(
      sameUnit("Cabaña Arroyo Grande", "Cabaña Arroyo Grande", hotel.units),
    ).toBe(true);
    expect(sameUnit("Cabaña", "Cabaña Arroyo", hotel.units)).toBe(false);
  });
});

describe("cotización igualada", () => {
  it("noches y seña salen del total nuevo, sin otro descuento por medio de pago", () => {
    const type = "t";
    const days = ["2027-03-09", "2027-03-10", "2027-03-11"];
    const q = {
      ok: true,
      nightly: days.map((date) => ({
        date,
        cents: 86_000_00,
        channelAdjustmentCents: 0,
      })),
      totalCents: NORMAL,
      depositPct: 30,
      depositCents: 77_400_00,
      paymentOptions: [
        { method: "cash", adjustmentPct: -10, totalCents: 1, depositCents: 1 },
      ],
      unitTypeId: type,
    } as unknown as Extract<ReturnType<typeof quoteStay>, { ok: true }>;
    const m = withMatchedTotal(q, 235_000_01);
    expect(m.totalCents).toBe(235_000_01);
    expect(m.nightly.reduce((s, n) => s + n.cents, 0)).toBe(235_000_01);
    expect(m.depositCents).toBe(70_500_00);
    expect(m.paymentOptions).toEqual([]);
  });
});

describe("fechas repetidas", () => {
  const c = (conversationId: string, checkIn: string, checkOut: string) => ({
    conversationId,
    checkIn,
    checkOut,
  });
  const today = "2027-03-01";
  it("dos huéspedes con noches en común avisan; el mismo dos veces, no", () => {
    expect(
      cheaperDates(
        [
          c("a", "2027-03-09", "2027-03-12"),
          c("a", "2027-03-09", "2027-03-12"),
        ],
        today,
      ),
    ).toEqual([]);
    expect(
      cheaperDates(
        [
          c("a", "2027-03-09", "2027-03-12"),
          c("b", "2027-03-12", "2027-03-14"),
        ],
        today,
      ),
    ).toEqual([]);
    expect(
      cheaperDates(
        [
          c("a", "2027-03-09", "2027-03-12"),
          c("b", "2027-03-10", "2027-03-14"),
          c("d", "2027-03-11", "2027-03-13"),
        ],
        today,
      ),
    ).toEqual([{ from: "2027-03-10", to: "2027-03-13", guests: 3 }]);
  });
  it("lo que ya pasó no cuenta", () => {
    expect(
      cheaperDates(
        [
          c("a", "2027-02-20", "2027-02-23"),
          c("b", "2027-02-20", "2027-02-23"),
        ],
        today,
      ),
    ).toEqual([]);
  });
});

describe("imágenes de la charla", () => {
  const img = {
    type: "image" as const,
    source: {
      type: "base64" as const,
      media_type: "image/png" as const,
      data: "a",
    },
  };
  it("toma las del último mensaje que traía alguna", () => {
    expect(lastImages([{ role: "user", content: "hola" }])).toBeNull();
    expect(
      lastImages([
        {
          role: "user",
          content: [{ ...img, source: { ...img.source, data: "vieja" } }],
        },
        { role: "assistant", content: "ok" },
        { role: "user", content: [img, { type: "text", text: "mirá" }] },
        { role: "assistant", content: "ok" },
        { role: "user", content: [{ type: "text", text: "¿y?" }] },
      ]),
    ).toEqual([img]);
    expect(
      lastImages([
        {
          role: "user",
          content: [{ type: "text", text: "[Imagen que no se pudo abrir]" }],
        },
      ]),
    ).toEqual([]);
  });
});
