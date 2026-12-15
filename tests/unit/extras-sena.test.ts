// Extras y seña de la reserva web: qué entra por defecto, qué elige el hotel y cómo da la cuenta.
import { describe, expect, it } from "vitest";
import { chargedWithDeposit, webTotals } from "@/domain/booking-engine/extras";

describe("extras en la seña", () => {
  it("por defecto van con la seña los que hay que preparar", () => {
    const auto = (
      category: Parameters<typeof chargedWithDeposit>[0]["category"],
    ) => chargedWithDeposit({ category, payAtProperty: null });
    for (const c of [
      "gift",
      "food",
      "spa",
      "transfer",
      "experience",
      "kids",
      "other",
    ] as const)
      expect(auto(c), c).toBe(true);
    for (const c of [
      "drinks",
      "late_checkout",
      "early_checkin",
      "upgrade",
    ] as const)
      expect(auto(c), c).toBe(false);
  });

  it("lo que elige el hotel manda", () => {
    expect(chargedWithDeposit({ category: "spa", payAtProperty: true })).toBe(
      false,
    );
    expect(
      chargedWithDeposit({ category: "late_checkout", payAtProperty: false }),
    ).toBe(true);
  });

  it("todos suman al total y los de la seña se cobran enteros por adelantado", () => {
    expect(
      webTotals(200_000_00, 30, [
        { quantity: 2, unitCents: 14_000_00, withDeposit: true },
        { quantity: 1, unitCents: 20_000_00, withDeposit: false },
      ]),
    ).toEqual({
      totalCents: 248_000_00,
      depositCents: 88_000_00,
      balanceCents: 160_000_00,
    });
    expect(webTotals(200_000_00, 30, [])).toEqual({
      totalCents: 200_000_00,
      depositCents: 60_000_00,
      balanceCents: 140_000_00,
    });
    // Con seña del 100%, lo que se paga en el hotel queda como resto.
    expect(
      webTotals(100_00, 100, [
        { quantity: 1, unitCents: 50_00, withDeposit: false },
      ]),
    ).toEqual({
      totalCents: 150_00,
      depositCents: 100_00,
      balanceCents: 50_00,
    });
  });
});
