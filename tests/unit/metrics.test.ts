// Métricas verificadas con casos chicos calculados a mano (docs/METRICAS.md).
import { describe, expect, it } from "vitest";
import {
  moneyOnTable,
  NO_REASON,
  NO_REPLY,
  type FollowupFact,
  type QuoteFact,
} from "@/domain/metrics/money-on-table";

function quote(over: Partial<QuoteFact> & Pick<QuoteFact, "id">): QuoteFact {
  return {
    opportunityId: null,
    conversationId: null,
    guestName: "Huésped",
    status: "expired",
    totalCents: 0,
    currency: "ARS",
    createdAt: "2026-11-20T12:00:00Z",
    validUntil: null,
    expiredAt: null,
    paidAt: null,
    lostReason: null,
    objections: [],
    lastInboundAt: null,
    isDemo: false,
    ...over,
  };
}

describe("Plata en la mesa y Recuperado por seguimiento", () => {
  // Período: 16/11 al 16/12/2026.
  const period = {
    from: new Date("2026-11-16T00:00:00Z"),
    to: new Date("2026-12-16T00:00:00Z"),
  };
  const now = new Date("2026-12-16T00:00:00Z");

  const quotes: QuoteFact[] = [
    // A: vencida, perdida por precio, con un seguimiento enviado. Cuenta $1.000.
    quote({
      id: "A",
      opportunityId: "o1",
      totalCents: 100_000,
      createdAt: "2026-11-29T12:00:00Z",
      expiredAt: "2026-12-01T12:00:00Z",
      lostReason: "Le pareció caro",
    }),
    // B: dos cotizaciones vencidas de la misma oportunidad: cuenta solo la última ($700).
    quote({
      id: "B1",
      opportunityId: "o2",
      totalCents: 50_000,
      createdAt: "2026-11-20T12:00:00Z",
      expiredAt: "2026-11-22T12:00:00Z",
    }),
    quote({
      id: "B2",
      opportunityId: "o2",
      totalCents: 70_000,
      createdAt: "2026-11-25T12:00:00Z",
      expiredAt: "2026-11-27T12:00:00Z",
      objections: ["Precio", "Lejos del centro"],
      lastInboundAt: "2026-11-26T12:00:00Z",
    }),
    // C: enviada con validez vencida (la tarea todavía no la marcó), en dólares, sin respuesta.
    quote({
      id: "C",
      opportunityId: "o3",
      status: "sent",
      currency: "USD",
      totalCents: 50_000,
      createdAt: "2026-12-08T12:00:00Z",
      validUntil: "2026-12-10T12:00:00Z",
      lastInboundAt: "2026-12-08T11:00:00Z",
    }),
    // D: vencida pero la oportunidad terminó pagando otra cotización (D2) después de un seguimiento.
    quote({
      id: "D1",
      opportunityId: "o4",
      totalCents: 80_000,
      createdAt: "2026-12-03T12:00:00Z",
      expiredAt: "2026-12-05T12:00:00Z",
    }),
    quote({
      id: "D2",
      opportunityId: "o4",
      status: "paid",
      totalCents: 90_000,
      createdAt: "2026-12-05T13:00:00Z",
      paidAt: "2026-12-06T12:00:00Z",
    }),
    // E: venció antes del período.
    quote({
      id: "E",
      opportunityId: "o5",
      totalCents: 999_000,
      createdAt: "2026-09-29T12:00:00Z",
      expiredAt: "2026-10-01T12:00:00Z",
    }),
    // F: pagada sin seguimiento: no es recuperada.
    quote({
      id: "F",
      opportunityId: "o6",
      status: "paid",
      totalCents: 40_000,
      paidAt: "2026-12-10T12:00:00Z",
    }),
    // G: pagada antes del seguimiento: no es recuperada.
    quote({
      id: "G",
      opportunityId: "o7",
      status: "paid",
      totalCents: 60_000,
      paidAt: "2026-12-12T12:00:00Z",
    }),
    // H: sin oportunidad, el huésped contestó y no hay motivo anotado ($200).
    quote({
      id: "H",
      totalCents: 20_000,
      createdAt: "2026-11-30T12:00:00Z",
      expiredAt: "2026-12-02T12:00:00Z",
      lastInboundAt: "2026-12-01T12:00:00Z",
    }),
  ];
  const followups: FollowupFact[] = [
    { quoteId: "A", status: "sent", sentAt: "2026-11-30T12:00:00Z" },
    { quoteId: "A", status: "cancelled", sentAt: null },
    { quoteId: "D2", status: "sent", sentAt: "2026-12-06T10:00:00Z" },
    { quoteId: "G", status: "sent", sentAt: "2026-12-13T12:00:00Z" },
    { quoteId: "C", status: "skipped", sentAt: null },
  ];

  const r = moneyOnTable(quotes, followups, period, now);

  it("suma las vencidas sin seña por moneda, una por oportunidad", () => {
    // A 100.000 + B2 70.000 + H 20.000 = 190.000 centavos ARS; C 50.000 centavos USD.
    expect(r.onTable.count).toBe(4);
    expect(r.onTable.totals).toEqual([
      { currency: "ARS", cents: 190_000 },
      { currency: "USD", cents: 50_000 },
    ]);
    expect(r.rows.map((x) => x.quoteId).sort()).toEqual(["A", "B2", "C", "H"]);
    expect(r.onTable.confidence).toBe("verified");
  });

  it("asigna el motivo: perdida, última objeción, sin respuesta o sin motivo", () => {
    const byId = Object.fromEntries(r.rows.map((x) => [x.quoteId, x.reason]));
    expect(byId).toEqual({
      A: "Le pareció caro",
      B2: "Lejos del centro",
      C: NO_REPLY,
      H: NO_REASON,
    });
    expect(r.reasonsConfidence).toBe("proxy");
  });

  it("recuperada: seña pagada en el período después de un seguimiento enviado", () => {
    expect(r.recovered).toEqual({
      count: 1,
      totals: [{ currency: "ARS", cents: 90_000 }],
      confidence: "proxy",
    });
  });

  it("cobertura de seguimiento: 1 de las 4 vencidas recibió seguimiento", () => {
    expect(r.withFollowup).toMatchObject({ count: 1, of: 4 });
  });

  it("con pagos de prueba lo recuperado baja a HIPÓTESIS", () => {
    const sim = moneyOnTable(quotes, followups, period, now, {
      paymentsSimulated: true,
    });
    expect(sim.recovered.confidence).toBe("hypothesis");
  });
});
