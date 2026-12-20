// Fechas flojas: tramos de 7 días entre la semana 2 y la 8 contra el objetivo, palanca sin bajar
// precio y textos sin vocabulario prohibido.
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
  it("no mira las dos primeras semanas y devuelve los dos peores tramos", () => {
    // Todo lleno salvo la semana 0 (vacía, no cuenta), la semana 3 (30%) y la 5 (50%) y la 6 (60%).
    const d = days((i) =>
      i < 7
        ? 0
        : i >= 21 && i < 28
          ? 3
          : i >= 35 && i < 42
            ? 5
            : i >= 42 && i < 49
              ? 6
              : 9,
    );
    const gaps = findGaps(d, 0.7);
    expect(gaps.map((g) => g.from)).toEqual([
      addDays("2027-03-01", 21),
      addDays("2027-03-01", 35),
    ]);
    expect(gaps[0]).toMatchObject({ occupancy: 0.3, freeNights: 49 });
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
