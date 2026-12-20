// Fechas flojas: tramos de 7 días desde la semana 1 hasta el horizonte, fin de semana y días de semana
// contra su propio objetivo, palanca sin bajar precio y textos sin vocabulario prohibido.
import { describe, expect, it } from "vitest";
import {
  findGaps,
  leverFor,
  proposalFor,
  reactivationFor,
  seasonOf,
} from "@/domain/contact/gaps";
import { addDays } from "@/domain/booking/stay";
import { contentProblems, wordingProblems } from "@/domain/email/content";

const days = (soldFor: (i: number) => number, units = 10) =>
  Array.from({ length: 57 }, (_, i) => ({
    day: addDays("2027-03-01", i),
    units,
    sold: soldFor(i),
  }));

describe("fechas flojas", () => {
  // El 1/3/2027 es lunes: el índice i cae viernes si i % 7 === 4 y sábado si i % 7 === 5.
  const weekendNight = (i: number) => i % 7 === 4 || i % 7 === 5;

  it("no mira la primera semana ni más allá del horizonte (30 días por defecto)", () => {
    // Vacío la primera semana y del día 35 al 41; el resto, lleno.
    const d = days((i) => (i < 7 || (i >= 35 && i < 42) ? 0 : 9));
    expect(findGaps(d, 0.7)).toEqual([]);
    const lejos = findGaps(d, 0.7, { horizonDays: 56 });
    expect(lejos.map((g) => [g.from, g.to])).toEqual([
      [addDays("2027-03-01", 35), addDays("2027-03-01", 41)],
    ]);
  });

  it("fin de semana y días de semana se miden cada uno contra su objetivo", () => {
    // Semana del día 7: días de semana al 90%, viernes y sábado al 50%.
    const d = days((i) => (i >= 7 && i < 14 && weekendNight(i) ? 5 : 9));
    const [gap] = findGaps(d, { weekday: 0.7, weekend: 0.7 });
    expect(gap).toMatchObject({
      from: addDays("2027-03-01", 7),
      weak: "weekend",
      weekendOccupancy: 0.5,
      weekdayOccupancy: 0.9,
      shortfall: 0.2,
    });
    expect(leverFor(gap!, { units: 10 })).toBe("theme");
    // Con objetivo de fin de semana más bajo, esa semana ya no es floja.
    expect(findGaps(d, { weekday: 0.7, weekend: 0.4 })).toEqual([]);
    // Al revés: fin de semana lleno y días de semana flojos, paquete de semana.
    const semana = days((i) => (i >= 7 && i < 14 && !weekendNight(i) ? 3 : 9));
    const [g2] = findGaps(semana, { weekday: 0.7, weekend: 0.85 });
    expect(g2).toMatchObject({
      weak: "weekday",
      weekdayOccupancy: 0.3,
      weekendOccupancy: 0.9,
    });
    expect(leverFor(g2!, { units: 10 })).toBe("package");
  });

  it("ordena por lo que más falta y devuelve como mucho dos", () => {
    const d = days((i) =>
      i >= 7 && i < 14 ? 6 : i >= 14 && i < 21 ? 2 : i >= 21 && i < 28 ? 4 : 9,
    );
    expect(findGaps(d, 0.7).map((g) => g.from)).toEqual([
      addDays("2027-03-01", 14),
      addDays("2027-03-01", 21),
    ]);
  });

  it("el último tramo llega justo al horizonte si tiene al menos 3 días", () => {
    const vacio = days(() => 0);
    expect(findGaps(vacio, 0.7, { horizonDays: 30, max: 9 }).at(-1)!.to).toBe(
      addDays("2027-03-01", 27),
    );
    expect(
      findGaps(vacio, 0.7, { horizonDays: 31, max: 9 }).at(-1),
    ).toMatchObject({
      from: addDays("2027-03-01", 28),
      to: addDays("2027-03-01", 30),
    });
  });

  it("con todo por encima del objetivo no propone nada", () => {
    expect(
      findGaps(
        days(() => 8),
        0.7,
      ),
    ).toEqual([]);
  });

  it("escasez solo si de verdad quedan pocas noches; si no, bonus o escapada", () => {
    const [gap] = findGaps(
      days((i) => (i >= 14 && i < 21 ? 6 : 9)),
      0.7,
    );
    expect(leverFor({ ...gap!, freeNights: 7 }, { units: 10 })).toBe(
      "scarcity",
    );
    expect(leverFor(gap!, { units: 10, benefit: "Botella de vino" })).toBe(
      "bonus",
    );
    expect(leverFor(gap!, { units: 10 })).toBe("theme");
  });

  it("la propuesta apunta a quien vino en esa época y no habla de descuentos", () => {
    const [gap] = findGaps(
      days((i) => (i >= 14 && i < 21 ? 2 : 9)),
      0.7,
    );
    for (const lever of [
      "package",
      "theme",
      "scarcity",
      "bonus",
      "risk_reducer",
    ] as const) {
      const p = proposalFor(gap!, lever, {
        name: "Cabañas",
        benefit: "Late check-out",
      });
      expect(p.rules).toEqual([
        { campo: "season", valor: seasonOf(gap!.from) },
        { campo: "no_future_booking", valor: "true" },
      ]);
      const text = [p.subject, ...p.blocks.map((b) => JSON.stringify(b))].join(
        " ",
      );
      expect(text).not.toMatch(/descuento|%|rebaja|\boff\b/i);
      expect(wordingProblems([p.subject])).toEqual([]);
    }
    expect(seasonOf("2027-07-10")).toBe("winter");
    expect(reactivationFor(12, { name: "Cabañas" }).rules[0]).toEqual({
      campo: "months_since_stay",
      valor: "12",
    });
  });
});

describe("el email de la propuesta pasa la revisión de una campaña", () => {
  it("todas las palancas y la reactivación", () => {
    const [gap] = findGaps(
      days((i) => (i >= 14 && i < 21 ? 2 : 9)),
      0.7,
    );
    const ctx = {
      bookingUrl: "https://example.com/r/x",
      whatsapp: "+5493510000000",
    };
    for (const lever of [
      "package",
      "theme",
      "scarcity",
      "bonus",
      "risk_reducer",
    ] as const) {
      const p = proposalFor(gap!, lever, {
        name: "Cabañas",
        benefit: "Late check-out",
      });
      expect(
        contentProblems({ subject: p.subject, blocks: p.blocks }, ctx),
      ).toEqual([]);
    }
    const r = reactivationFor(12, { name: "Cabañas" });
    expect(
      contentProblems({ subject: r.subject, blocks: r.blocks }, ctx),
    ).toEqual([]);
  });
});

describe("escasez solo si es real", () => {
  it("un hotel chico vacío no dice que quedan pocas noches", () => {
    const [gap] = findGaps(
      days(() => 0, 1),
      0.7,
    );
    expect(gap!.occupancy).toBe(0);
    expect(leverFor(gap!, { units: 1 })).not.toBe("scarcity");
  });
});
