// Reglas de números sin base: feriados, sugerencias de tarifa, costos que se repiten, avisos e informe.
import { describe, expect, it } from "vitest";
import { alertsFrom, type AlertFacts } from "@/domain/alerts/rules";
import { addDays } from "@/domain/booking/stay";
import { costsOfMonth, type CostRow } from "@/domain/revenue/costs";
import { easter, holidays, longWeekends } from "@/domain/revenue/holidays";
import { monthOf, shiftMonth, waitText } from "@/domain/revenue/panel";
import { suggestRates, type DayFacts } from "@/domain/revenue/rate-rules";
import {
  inventedNumbers,
  lastWeek,
  templateReport,
  type ReportFacts,
} from "@/domain/revenue/report";

describe("feriados de Argentina", () => {
  it("Pascua y trasladables", () => {
    expect([2024, 2025, 2026, 2027].map(easter)).toEqual([
      "2024-03-31",
      "2025-04-20",
      "2026-04-05",
      "2027-03-28",
    ]);
    const day = (y: number, n: string) =>
      holidays(y).find((h) => h.name === n)!.day;
    expect(day(2026, "Güemes")).toBe("2026-06-15"); // miércoles 17 pasa al lunes 15
    expect(day(2026, "Diversidad Cultural")).toBe("2026-10-12"); // ya es lunes
    expect(day(2027, "Soberanía Nacional")).toBe("2027-11-20"); // sábado: no se mueve
  });
  it("fines de semana largos: noches del jueves o del viernes al domingo", () => {
    const list = longWeekends("2027-02-01", "2027-03-31");
    expect(list.map((w) => [w.from, w.to])).toEqual([
      ["2027-02-05", "2027-02-07"],
      ["2027-03-25", "2027-03-27"],
    ]);
  });
});

describe("sugerencias de tarifa", () => {
  const today = "2027-05-03";
  const facts = (over: (i: number) => Partial<DayFacts>, n = 60): DayFacts[] =>
    Array.from({ length: n }, (_, i) => ({
      unitTypeId: "a",
      day: addDays(today, i),
      units: 10,
      free: 8,
      sold: 2,
      lastYear: 0,
      priceCents: 100_00,
      currency: "ARS" as const,
      ...over(i),
    }));

  it("pocas unidades con tiempo por delante: junta las noches seguidas", () => {
    const s = suggestRates(
      facts((i) => (i >= 35 && i <= 37 ? { free: 2 } : {})),
      today,
      [],
    );
    expect(s).toMatchObject([
      { from: addDays(today, 35), to: addDays(today, 37), pct: 10 },
    ]);
    expect(s[0]!.reasons[0]!.text).toBe(
      "Quedan 2 unidades de 10 y faltan 35 días.",
    );
  });
  it("nunca sugiere en fechas flojas, llenas, sin precio o a menos de una semana", () => {
    expect(
      suggestRates(
        facts(() => ({})),
        today,
        [],
      ),
    ).toEqual([]);
    expect(
      suggestRates(
        facts(() => ({ free: 0 })),
        today,
        [],
      ),
    ).toEqual([]);
    expect(
      suggestRates(
        facts(() => ({ free: 1, priceCents: null })),
        today,
        [],
      ),
    ).toEqual([]);
    expect(
      suggestRates(
        facts(() => ({ free: 1, sold: 9, lastYear: 1 }), 7),
        today,
        [],
      ),
    ).toEqual([]);
  });
  it("un feriado solo cuenta si ya se está vendiendo, y todo junto no pasa de 25%", () => {
    const event = [
      {
        name: "Fiesta",
        from: addDays(today, 40),
        to: addDays(today, 40),
        kind: "event" as const,
      },
    ];
    expect(
      suggestRates(
        facts(() => ({})),
        today,
        event,
      ),
    ).toEqual([]);
    const s = suggestRates(
      facts((i) => (i === 40 ? { free: 1, sold: 30, lastYear: 10 } : {})),
      today,
      event,
    ).find((x) => x.from === addDays(today, 40))!;
    expect(s.reasons.map((r) => r.kind)).toEqual(["scarcity", "pace", "event"]);
    expect(s.pct).toBe(25);
    for (const x of suggestRates(
      facts((i) => ({ free: i % 10 })),
      today,
      event,
    ))
      expect(x.pct).toBeGreaterThan(0);
  });
});

describe("costos del mes", () => {
  const row = (o: Partial<CostRow>): CostRow => ({
    id: "1",
    category: "fixed",
    name: "Luz",
    amount_cents: 100,
    currency: "ARS",
    period_month: "2026-10-01",
    recurring: true,
    ...o,
  });
  it("lo que se repite sigue con el último importe; lo que no, queda en su mes", () => {
    const rows = [
      row({}),
      row({ id: "2", period_month: "2026-11-01", amount_cents: 120 }),
      row({ id: "3", name: "Arreglo", recurring: false }),
    ];
    expect(costsOfMonth(rows, "2026-10").map((c) => c.id)).toEqual(["1", "3"]);
    expect(costsOfMonth(rows, "2026-12")).toMatchObject([
      { id: "2", amount_cents: 120, repeated: true },
    ]);
    expect(costsOfMonth(rows, "2026-09")).toEqual([]);
  });
});

describe("avisos", () => {
  const calm: AlertFacts = {
    ads: [],
    tiredAds: [],
    waiting: 0,
    response: { answered: 0, medianSeconds: null },
    lowPulses: 0,
    unpaidLinks: 0,
    adRules: [],
    budgets: [],
    channels: [],
    bookingCheaper: [],
  };
  const run = (o: Partial<AlertFacts>) =>
    alertsFrom({ ...calm, ...o }, (c) => `$${c / 100}`);
  it("sin problemas, nada", () => expect(run({})).toEqual([]));
  it("pauta: compara contra las cuatro semanas anteriores y pide datos suficientes", () => {
    const ad = {
      accountId: "x",
      name: "Cuenta",
      currency: "ARS" as const,
      confidence: "proxy" as const,
      before: { spendCents: 40_000, qualified: 40 },
    };
    expect(
      run({ ads: [{ ...ad, recent: { spendCents: 14_000, qualified: 10 } }] }),
    ).toEqual([]);
    expect(
      run({ ads: [{ ...ad, recent: { spendCents: 15_000, qualified: 10 } }] }),
    ).toMatchObject([{ kind: "ads_cost", confidence: "proxy" }]);
    expect(
      run({ ads: [{ ...ad, recent: { spendCents: 3_000, qualified: 0 } }] }),
    ).toHaveLength(1);
    expect(
      run({
        ads: [
          {
            ...ad,
            before: { spendCents: 100, qualified: 2 },
            recent: { spendCents: 9_000, qualified: 1 },
          },
        ],
      }),
    ).toEqual([]);
  });
  it("presupuesto: avisa al 80% y cambia al llegar al tope", () => {
    const b = (used: number) =>
      run({ budgets: [{ kind: "ai", used, limit: 100, alertPct: 80 }] });
    expect(b(79)).toEqual([]);
    expect(b(80)[0]).toMatchObject({
      severity: "medium",
      title: "Se está terminando el presupuesto de inteligencia artificial",
    });
    expect(b(100)[0]!.severity).toBe("high");
  });
  it("lo urgente va primero y el singular se escribe bien", () => {
    const list = run({ unpaidLinks: 1, waiting: 2 });
    expect(list.map((a) => a.title)).toEqual([
      "2 consultas esperan respuesta",
      "1 link de pago sin pagar",
    ]);
  });
});

describe("informe semanal", () => {
  const facts: ReportFacts = {
    facts: [
      {
        key: "occupancy",
        label: "Ocupación",
        value: "41%",
        before: "26%",
        confidence: "verified",
        audience: "owner",
      },
      {
        key: "adr",
        label: "ADR",
        value: "$ 125.073",
        before: null,
        confidence: "verified",
        audience: "technical",
      },
    ],
    notes: ["Hay 3 pendientes."],
  };
  it("semana completa, de lunes a domingo", () => {
    expect(lastWeek("2026-12-21")).toEqual({
      from: "2026-12-14",
      to: "2026-12-20",
    });
    expect(lastWeek("2026-12-20")).toEqual({
      from: "2026-12-07",
      to: "2026-12-13",
    });
  });
  it("encuentra los números que no están en los datos", () => {
    expect(
      inventedNumbers(
        ["Subió de 26% a 41%, con 3 pendientes y ADR de $ 125.073."],
        facts,
        "",
      ),
    ).toEqual([]);
    expect(inventedNumbers(["Subió 15 puntos."], facts, "")).toEqual(["15"]);
  });
  it("la versión del dueño no lleva los datos técnicos", () => {
    expect(JSON.stringify(templateReport(facts, "owner", "x"))).not.toContain(
      "ADR",
    );
    expect(JSON.stringify(templateReport(facts, "technical", "x"))).toContain(
      "ADR",
    );
  });
});

it("meses y esperas", () => {
  expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  expect(monthOf("cualquiera", "2026-12-22")).toEqual({
    key: "2026-12",
    from: "2026-12-01",
    to: "2026-12-31",
  });
  expect([45, 120, 7800, 200_000, null].map(waitText)).toEqual([
    "45 segundos",
    "2 min",
    "2 h 10 min",
    "2 días",
    "Sin dato",
  ]);
});
