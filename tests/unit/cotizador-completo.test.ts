// Cotizador completo (día 7): cada caso tiene el resultado calculado a mano en el comentario.
import { describe, expect, it } from "vitest";
import {
  channelPct,
  quoteStay,
  quoteValidUntil,
  type QuoteData,
  type QuoteRequest,
} from "@/domain/booking/quote";
import {
  addDays,
  applyPct,
  depositCents,
  evaluateStay,
  restrictionsFor,
  roundDiv,
  type Rate,
  type Restriction,
} from "@/domain/booking/stay";

const T = "cabana";
const P = "plan-estandar";
const Q = "plan-flexible";
const NOW = new Date("2027-01-10T15:00:00Z"); // 12 h en Argentina

/** Precio de una noche según el mes: así se ve el cambio de mes y de año en el desglose. */
function priceFor(date: string): number {
  if (date.startsWith("2027-12")) return 12_000_000; // $ 120.000
  if (date.startsWith("2028-01")) return 15_000_000; // $ 150.000
  if (date.slice(5, 7) === "02") return 8_000_000; // $ 80.000
  return 10_000_000; // $ 100.000
}

function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

const ALL = [
  ...days("2027-01-01", "2027-03-05"),
  ...days("2027-11-01", "2028-03-05"),
];

function rate(date: string, plan = P): Rate {
  return {
    unitTypeId: T,
    ratePlanId: plan,
    date,
    priceCents: priceFor(date),
    extraAdultCents: 2_000_000, // $ 20.000
    extraChildCents: 1_000_000, // $ 10.000
  };
}

function restriction(date: string, r: Partial<Restriction>): Restriction {
  return {
    unitTypeId: T,
    ratePlanId: null,
    channel: null,
    date,
    closed: false,
    closedToArrival: false,
    closedToDeparture: false,
    minNights: null,
    maxNights: null,
    ...r,
  };
}

function data(over: Partial<QuoteData> = {}): QuoteData {
  return {
    unitTypes: [
      { id: T, name: "Cabaña", maxAdults: 4, maxChildren: 3, maxOccupancy: 6 },
    ],
    nights: ALL.map((d) => ({
      unitTypeId: T,
      night: d,
      available: 2,
      verified: true,
    })),
    restrictions: [],
    rates: ALL.map((d) => rate(d)),
    ratePlans: [
      {
        id: P,
        name: "Estándar",
        depositPct: 30,
        includes: "Desayuno",
        refundable: true,
      },
    ],
    channelAdjustments: [],
    paymentRules: [],
    ...over,
  };
}

function req(
  checkIn: string,
  checkOut: string,
  over: Partial<QuoteRequest> = {},
): QuoteRequest {
  return {
    unitTypeId: T,
    checkIn,
    checkOut,
    adults: 2,
    children: 0,
    now: NOW,
    today: "2027-01-10",
    ...over,
  };
}

function ok(q: ReturnType<typeof quoteStay>) {
  if (!q.ok) throw new Error(`Esperaba cotización, vino ${q.reason}`);
  return q;
}

describe("bordes de calendario", () => {
  it("cambio de mes: 30/1 al 2/2 suma 100.000 + 100.000 + 80.000", () => {
    const q = ok(quoteStay(data(), req("2027-01-30", "2027-02-02")));
    expect(q.nightly.map((n) => [n.date, n.cents])).toEqual([
      ["2027-01-30", 10_000_000],
      ["2027-01-31", 10_000_000],
      ["2027-02-01", 8_000_000],
    ]);
    expect(q.totalCents).toBe(28_000_000);
    // Seña 30 % de $ 280.000 = $ 84.000
    expect(q.depositCents).toBe(8_400_000);
  });

  it("cambio de año: 31/12 al 2/1 suma 120.000 + 150.000", () => {
    const q = ok(quoteStay(data(), req("2027-12-31", "2028-01-02")));
    expect(q.nightly.map((n) => n.date)).toEqual(["2027-12-31", "2028-01-01"]);
    expect(q.totalCents).toBe(27_000_000);
  });

  it("29 de febrero: en 2028 del 28/2 al 1/3 son dos noches; en 2027 una", () => {
    const bis = ok(quoteStay(data(), req("2028-02-28", "2028-03-01")));
    expect(bis.nightly.map((n) => n.date)).toEqual([
      "2028-02-28",
      "2028-02-29",
    ]);
    expect(bis.totalCents).toBe(16_000_000);
    const comun = ok(quoteStay(data(), req("2027-02-28", "2027-03-01")));
    expect(comun.nights).toBe(1);
    expect(comun.totalCents).toBe(8_000_000);
  });
});

describe("restricciones", () => {
  // Fin de semana largo marcado en restrictions: mínima de 3 noches llegando el sábado 20/11.
  const feriado = data({
    restrictions: [
      restriction("2027-11-20", { minNights: 3 }),
      restriction("2027-11-21", { minNights: 2 }),
    ],
  });

  it("feriado con estadía mínima: llegar el 20 por 2 noches no, por 3 sí", () => {
    expect(quoteStay(feriado, req("2027-11-20", "2027-11-22"))).toEqual({
      ok: false,
      reason: "min_nights",
      minNights: 3,
    });
    expect(ok(quoteStay(feriado, req("2027-11-20", "2027-11-23"))).nights).toBe(
      3,
    );
  });

  it("la mínima manda según el día de llegada (llegar el 19 por 2 noches se puede)", () => {
    expect(quoteStay(feriado, req("2027-11-19", "2027-11-21")).ok).toBe(true);
  });

  it("CTA bloquea solo si se llega ese día; CTD solo si se sale ese día", () => {
    const d = data({
      restrictions: [
        restriction("2027-01-15", { closedToArrival: true }),
        restriction("2027-01-18", { closedToDeparture: true }),
      ],
    });
    expect(quoteStay(d, req("2027-01-15", "2027-01-17"))).toMatchObject({
      ok: false,
      reason: "closed_to_arrival",
    });
    expect(quoteStay(d, req("2027-01-14", "2027-01-16")).ok).toBe(true);
    expect(quoteStay(d, req("2027-01-16", "2027-01-18"))).toMatchObject({
      ok: false,
      reason: "closed_to_departure",
    });
    expect(quoteStay(d, req("2027-01-17", "2027-01-19")).ok).toBe(true);
  });

  it("estadía máxima: 7 noches sí, 8 no", () => {
    const d = data({
      restrictions: [restriction("2027-01-20", { maxNights: 7 })],
    });
    expect(quoteStay(d, req("2027-01-20", "2027-01-27")).ok).toBe(true);
    expect(quoteStay(d, req("2027-01-20", "2027-01-28"))).toMatchObject({
      ok: false,
      reason: "max_nights",
    });
  });

  it("noche cerrada en el medio de la estadía", () => {
    const d = data({
      restrictions: [restriction("2027-01-21", { closed: true })],
    });
    expect(quoteStay(d, req("2027-01-20", "2027-01-23"))).toMatchObject({
      ok: false,
      reason: "closed",
    });
    // Salir el día cerrado sí se puede: esa noche no se duerme.
    expect(quoteStay(d, req("2027-01-19", "2027-01-21")).ok).toBe(true);
  });

  it("anticipación mínima y máxima según hoy (sin hoy no se controla)", () => {
    const d = data({
      restrictions: [
        restriction("2027-01-12", { minAdvanceDays: 3 }),
        restriction("2027-03-01", { maxAdvanceDays: 30 }),
      ],
    });
    // Hoy 10/1: faltan 2 días para el 12 (pide 3).
    expect(quoteStay(d, req("2027-01-12", "2027-01-14"))).toMatchObject({
      ok: false,
      reason: "min_advance",
    });
    expect(
      quoteStay(d, req("2027-01-12", "2027-01-14", { today: "2027-01-09" })).ok,
    ).toBe(true);
    // Del 10/1 al 1/3 hay 50 días (pide máximo 30).
    expect(quoteStay(d, req("2027-03-01", "2027-03-03"))).toMatchObject({
      ok: false,
      reason: "max_advance",
    });
    expect(
      quoteStay(d, req("2027-03-01", "2027-03-03", { today: undefined })).ok,
    ).toBe(true);
  });

  it("restricción de un canal: solo vale cotizando para ese canal", () => {
    const d = data({
      restrictions: [
        restriction("2027-01-20", { channel: "booking", closed: true }),
      ],
    });
    const r = req("2027-01-20", "2027-01-22");
    expect(quoteStay(d, { ...r, channel: "booking" })).toMatchObject({
      ok: false,
      reason: "closed",
    });
    expect(quoteStay(d, r).ok).toBe(true);
    expect(quoteStay(d, { ...r, channel: "direct_web" }).ok).toBe(true);
  });

  it("restricción de un plan: si ese plan está cerrado se vende con otro", () => {
    const d = data({
      rates: [...ALL.map((x) => rate(x)), ...ALL.map((x) => rate(x, Q))],
      ratePlans: [
        {
          id: P,
          name: "Estándar",
          depositPct: 30,
          includes: null,
          refundable: true,
        },
        {
          id: Q,
          name: "Flexible",
          depositPct: 50,
          includes: null,
          refundable: true,
        },
      ],
      restrictions: [
        restriction("2027-01-20", { ratePlanId: P, closed: true }),
      ],
    });
    const q = ok(quoteStay(d, req("2027-01-20", "2027-01-22")));
    expect(q.ratePlan.id).toBe(Q);
    expect(q.depositPct).toBe(50);
    expect(
      quoteStay(d, req("2027-01-20", "2027-01-22", { ratePlanId: P })),
    ).toMatchObject({
      ok: false,
      reason: "closed",
    });
  });

  it("varias filas el mismo día: gana la más restrictiva", () => {
    const merged = restrictionsFor(
      [
        restriction("2027-01-20", { minNights: 2, maxNights: 10 }),
        restriction("2027-01-20", {
          channel: "booking",
          minNights: 4,
          maxNights: 7,
        }),
        restriction("2027-01-20", { ratePlanId: "otro", closed: true }),
      ],
      T,
      "2027-01-20",
      P,
      "booking",
    );
    expect(merged).toMatchObject({ closed: false, minNights: 4, maxNights: 7 });
  });
});

describe("capacidad, chicos y persona extra", () => {
  const r = req("2027-01-20", "2027-01-22");

  it("chicos de 2, 3 y 12 años: paga el de 3 y el de 12; el de 2 no", () => {
    const q = ok(
      quoteStay(data(), { ...r, children: 3, childrenAges: [2, 3, 12] }),
    );
    // Por noche: 100.000 + 2 x 10.000 = 120.000; dos noches = 240.000
    expect(q.nightly[0]).toMatchObject({
      baseCents: 10_000_000,
      extraChildrenCents: 2_000_000,
      cents: 12_000_000,
    });
    expect(q.totalCents).toBe(24_000_000);
  });

  it("el bebé ocupa lugar: con máximo de 2 chicos, tres chicos (uno de 2 años) no entran", () => {
    const d = data();
    d.unitTypes = [{ ...d.unitTypes[0]!, maxChildren: 2 }];
    expect(
      quoteStay(d, { ...r, children: 3, childrenAges: [2, 3, 12] }),
    ).toMatchObject({ ok: false, reason: "capacity" });
  });

  it("edades incompletas: pagan todos los chicos", () => {
    const q = ok(quoteStay(data(), { ...r, children: 2, childrenAges: [2] }));
    expect(q.nightly[0]!.extraChildrenCents).toBe(2_000_000);
  });

  it("tercer adulto paga el adicional", () => {
    const q = ok(quoteStay(data(), { ...r, adults: 3 }));
    // 100.000 + 20.000 = 120.000 por noche
    expect(q.nightly[0]!.extraAdultsCents).toBe(2_000_000);
    expect(q.totalCents).toBe(24_000_000);
  });

  it("más gente que la ocupación máxima no se cotiza", () => {
    expect(quoteStay(data(), { ...r, adults: 4, children: 3 })).toMatchObject({
      ok: false,
      reason: "capacity",
    });
  });
});

describe("canal, medio de pago, seña y validez", () => {
  const r = req("2027-01-20", "2027-01-22");

  it("ajuste de OTA noche por noche: Booking +15 % sobre 100.000 = 115.000", () => {
    const d = data({
      channelAdjustments: [{ channel: "booking", adjustmentPct: 15 }],
    });
    const q = ok(quoteStay(d, { ...r, channel: "booking" }));
    expect(q.subtotalCents).toBe(20_000_000);
    expect(q.nightly[0]).toMatchObject({
      channelAdjustmentCents: 1_500_000,
      cents: 11_500_000,
    });
    expect(q.totalCents).toBe(23_000_000);
    expect(q.channelAdjustmentPct).toBe(15);
    // Seña sobre el total con ajuste: 30 % de 230.000 = 69.000
    expect(q.depositCents).toBe(6_900_000);
  });

  it("el ajuste de canal solo vale para OTAs", () => {
    const adj = [
      { channel: "booking", adjustmentPct: 15 },
      { channel: "direct_web", adjustmentPct: 10 },
    ];
    expect(channelPct(adj, "direct_web")).toBe(0);
    expect(channelPct(adj, null)).toBe(0);
    expect(channelPct(adj, "airbnb")).toBe(0);
    expect(channelPct(adj, "booking")).toBe(15);
  });

  it("ajuste con decimales se redondea al centavo en cada noche", () => {
    // 333,33 x 1,155 = 384,99615 -> 385,00
    expect(applyPct(33_333, 15.5)).toBe(38_500);
    const d = data({
      rates: ALL.map((x) => ({ ...rate(x), priceCents: 33_333 })),
      channelAdjustments: [{ channel: "despegar", adjustmentPct: 15.5 }],
    });
    const q = ok(quoteStay(d, { ...r, channel: "despegar" }));
    expect(q.nightly.map((n) => n.cents)).toEqual([38_500, 38_500]);
    expect(q.totalCents).toBe(77_000);
  });

  it("medio de pago con descuento y con recargo, cada uno con su seña", () => {
    const d = data({
      paymentRules: [
        { method: "cash", adjustmentPct: -10 },
        { method: "credit", adjustmentPct: 8.5 },
      ],
    });
    const q = ok(quoteStay(d, r));
    // Total 200.000: efectivo 180.000 (seña 54.000); crédito 217.000 (seña 65.100)
    expect(q.paymentOptions).toEqual([
      {
        method: "cash",
        adjustmentPct: -10,
        totalCents: 18_000_000,
        depositCents: 5_400_000,
      },
      {
        method: "credit",
        adjustmentPct: 8.5,
        totalCents: 21_700_000,
        depositCents: 6_510_000,
      },
    ]);
  });

  it("descuento de medio de pago con centavos: 333,33 menos 10 % = 299,997 -> 300,00", () => {
    expect(applyPct(33_333, -10)).toBe(30_000);
  });

  it("seña redondeada a pesos, mitades para arriba y nunca más que el total", () => {
    // 30 % de 333.333,50 = 100.000,05 -> 100.000
    expect(depositCents(33_333_350, 30)).toBe(10_000_000);
    // 25 % de 10,00 = 2,50 -> 3
    expect(depositCents(1_000, 25)).toBe(300);
    // 100 % de 0,50 = 0,50 -> 1 peso, pero no puede pasar el total
    expect(depositCents(50, 100)).toBe(50);
    expect(depositCents(0, 30)).toBe(0);
  });

  it("redondeo con negativos: mitades lejos de cero", () => {
    expect(roundDiv(5n, 2n)).toBe(3n);
    expect(roundDiv(-5n, 2n)).toBe(-3n);
    expect(roundDiv(4n, 3n)).toBe(1n);
  });

  it("validez: 48 h, pero nunca después del fin del día de llegada", () => {
    expect(quoteValidUntil(NOW, "2027-01-20")).toBe("2027-01-12T15:00:00.000Z");
    // Llega mañana (11/1): vence a las 23:59:59 del 11 en Argentina.
    expect(quoteValidUntil(NOW, "2027-01-11")).toBe("2027-01-12T02:59:59.000Z");
    expect(quoteValidUntil(NOW, "2027-01-20", 2)).toBe(
      "2027-01-10T17:00:00.000Z",
    );
    expect(ok(quoteStay(data(), r)).validUntil).toBe(
      "2027-01-12T15:00:00.000Z",
    );
  });
});

describe("planes y verificación", () => {
  const r = req("2027-01-20", "2027-01-22");

  it("disponibilidad no verificada se cotiza pero lo informa", () => {
    const d = data();
    d.nights = d.nights.map((n) => ({ ...n, verified: false }));
    expect(ok(quoteStay(d, r)).verified).toBe(false);
  });

  it("sin lugar no cotiza", () => {
    const d = data();
    d.nights = d.nights.map((n) =>
      n.night === "2027-01-21" ? { ...n, available: 0 } : n,
    );
    expect(quoteStay(d, r)).toMatchObject({ ok: false, reason: "sold_out" });
  });

  it("plan inexistente o inactivo no cotiza; tipo inexistente tampoco", () => {
    expect(quoteStay(data(), { ...r, ratePlanId: "otro" })).toMatchObject({
      ok: false,
      reason: "unknown_rate_plan",
    });
    expect(quoteStay(data(), { ...r, unitTypeId: "x" })).toMatchObject({
      ok: false,
      reason: "unknown_unit_type",
    });
    // Tarifas de un plan que no está activo (no viene en ratePlans) no cuentan.
    const d = data({ ratePlans: [] });
    expect(quoteStay(d, r)).toMatchObject({ ok: false, reason: "no_rate" });
  });

  it("evaluateStay devuelve el plan con el que se puede vender", () => {
    expect(evaluateStay(data(), r)[0]).toMatchObject({
      ok: true,
      ratePlanId: P,
    });
  });
});
