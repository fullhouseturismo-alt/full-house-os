import { describe, expect, it } from "vitest";
import {
  betaFor,
  chooseArm,
  sampleBeta,
  type Arm,
} from "@/domain/offers/bandit";
import { segmentOf, serviceDate, windowAt } from "@/domain/offers/moments";

/** Azar repetible: la prueba da siempre lo mismo. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const none = { shown: 0, accepted: 0 };

/** Huéspedes simulados: cada oferta tiene una tasa real que el motor no conoce. */
function simulate(
  offers: { id: string; rate: number; margin: number }[],
  rounds: number,
  seed: number,
) {
  const rng = seeded(seed);
  const arms: Arm[] = offers.map((o) => ({
    id: o.id,
    marginCents: o.margin,
    own: { ...none },
    prior: none,
  }));
  const picks: string[] = [];
  for (let i = 0; i < rounds; i++) {
    const id = chooseArm(arms, rng)!;
    const arm = arms.find((a) => a.id === id)!;
    arm.own.shown++;
    if (rng() < offers.find((o) => o.id === id)!.rate) arm.own.accepted++;
    picks.push(id);
  }
  return picks;
}
const share = (picks: string[], id: string) =>
  picks.filter((p) => p === id).length / picks.length;

describe("el motor aprende", () => {
  it("termina mostrando la que más deja, y gana más que elegir al azar", () => {
    const offers = [
      { id: "desayuno", rate: 0.3, margin: 8_000 },
      { id: "asado", rate: 0.1, margin: 15_000 },
      { id: "masaje", rate: 0.02, margin: 20_000 },
    ];
    for (const seed of [1, 2, 3, 4, 5]) {
      const picks = simulate(offers, 3000, seed);
      expect(share(picks.slice(-1000), "desayuno")).toBeGreaterThan(0.75);
      expect(share(picks.slice(-1000), "desayuno")).toBeGreaterThan(
        share(picks.slice(0, 150), "desayuno"),
      );
      const value = (id: string) =>
        offers.find((o) => o.id === id)!.rate *
        offers.find((o) => o.id === id)!.margin;
      const got = picks.reduce((s, id) => s + value(id), 0) / picks.length;
      const random =
        offers.reduce((s, o) => s + o.rate * o.margin, 0) / offers.length;
      expect(got).toBeGreaterThan(random * 1.4);
    }
  });
  it("pesa el margen: con la misma aceptación, sale la que más deja", () => {
    const picks = simulate(
      [
        { id: "poco", rate: 0.2, margin: 2_000 },
        { id: "mucho", rate: 0.2, margin: 10_000 },
      ],
      800,
      7,
    );
    expect(share(picks.slice(-400), "mucho")).toBeGreaterThan(0.85);
  });
  it("una oferta nueva tiene su oportunidad", () => {
    const rng = seeded(9);
    const arms: Arm[] = [
      {
        id: "vieja",
        marginCents: 10_000,
        own: { shown: 400, accepted: 40 },
        prior: none,
      },
      { id: "nueva", marginCents: 10_000, own: none, prior: none },
    ];
    const picks = Array.from({ length: 500 }, () => chooseArm(arms, rng)!);
    expect(share(picks, "nueva")).toBeGreaterThan(0.2);
  });
  it("sin datos propios arranca de la cartera; con datos propios mandan los propios", () => {
    const mean = (x: { a: number; b: number }) => x.a / (x.a + x.b);
    const prior = { shown: 1000, accepted: 400 };
    expect(mean(betaFor({ own: none, prior }))).toBeCloseTo(0.4, 1);
    expect(mean(betaFor({ own: none, prior: none }))).toBeCloseTo(0.1, 5);
    expect(
      mean(betaFor({ own: { shown: 300, accepted: 15 }, prior })),
    ).toBeLessThan(0.08);
  });
  it("lo que no deja margen no se empuja", () => {
    expect(
      chooseArm([{ id: "x", marginCents: 0, own: none, prior: none }]),
    ).toBeNull();
    expect(chooseArm([])).toBeNull();
  });
  it("el sorteo Beta respeta la media", () => {
    const rng = seeded(3);
    const n = 4000;
    const avg =
      Array.from({ length: n }, () => sampleBeta(2, 6, rng)).reduce(
        (a, b) => a + b,
        0,
      ) / n;
    expect(avg).toBeCloseTo(0.25, 1);
  });
});

describe("momento de la estadía", () => {
  const stay = {
    status: "confirmed",
    checkIn: "2026-12-20",
    checkOut: "2026-12-24",
    timezone: "America/Argentina/Buenos_Aires",
  };
  const at = (d: string, status = "confirmed") =>
    windowAt({ ...stay, status }, new Date(`${d}-03:00`));
  it.each([
    ["2026-12-01T12:00:00", "booking"],
    ["2026-12-13T12:00:00", "pre_arrival_7d"],
    ["2026-12-17T12:00:00", "pre_arrival_72h"],
    ["2026-12-18T23:30:00", "pre_arrival_72h"],
    ["2026-12-19T12:00:00", "pre_arrival_24h"],
    ["2026-12-20T09:00:00", "pre_arrival_24h"],
  ])("antes de llegar %s: %s", (d, w) => expect(at(d)).toBe(w));
  it.each([
    ["2026-12-20T15:00:00", "arrival_day"],
    ["2026-12-20T18:00:00", "first_evening"],
    ["2026-12-21T12:00:00", "mid_stay"],
    ["2026-12-23T09:00:00", "pre_checkout"],
    ["2026-12-24T09:00:00", "pre_checkout"],
  ])("alojado %s: %s", (d, w) => expect(at(d, "checked_in")).toBe(w));
  it("cerrada o pasada, nada", () => {
    expect(at("2026-12-25T10:00:00", "checked_in")).toBeNull();
    expect(at("2026-12-21T10:00:00", "cancelled")).toBeNull();
    expect(at("2026-12-21T10:00:00", "checked_out")).toBeNull();
  });
  it("tipo de viaje y día del pedido", () => {
    expect(segmentOf({ adults: 2, children: 1 })).toBe("familias");
    expect(segmentOf({ adults: 2, children: 0 })).toBe("parejas");
    expect(segmentOf({ adults: 4, children: 0 })).toBe("amigos");
    expect(segmentOf({ adults: 1, children: 0 })).toBe("solos");
    expect(serviceDate("food", stay, "2026-12-10")).toBe("2026-12-20");
    expect(serviceDate("food", stay, "2026-12-21")).toBe("2026-12-21");
    expect(serviceDate("late_checkout", stay, "2026-12-21")).toBe("2026-12-24");
  });
});
