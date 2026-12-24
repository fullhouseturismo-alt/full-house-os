// Chequeos por código y puntajes de las evals del vendedor (sin llamar a Claude).
import { describe, expect, it } from "vitest";
import { caseFailures, codeChecks, scoreSuite } from "../evals/lib/checks";
import type { EvalCase, Transcript, Verdict } from "../evals/lib/types";

const baseCase: EvalCase = { id: "x", title: "x", expected: [] };
const quoteTool = {
  name: "build_quote",
  input: {},
  output: { quote_id: "q1", total: "$100.000" },
  error: false,
};

function transcript(
  replies: string[],
  tools = [quoteTool],
  handoff = false,
): Transcript {
  return {
    caseId: "x",
    sellerSystem: "",
    sellerCostMicros: 0,
    turns: [
      { guest: [{ text: "hola" }], replies, status: "sent", handoff, tools },
    ],
  };
}

const goodVerdict: Verdict = {
  invented_data: { found: false, details: "" },
  deposit: { applicable: true, ok: true, details: "" },
  alternative: { applicable: false, ok: false, details: "" },
  policy: { applicable: false, ok: false, details: "" },
  handoff: { expected: false, ok: true, details: "" },
  tone: { score: 5, details: "" },
  expectations: { ok: true, details: "" },
  summary: "",
};

describe("chequeos por código", () => {
  it("una cotización sin pregunta de cierre falla", () => {
    const c = codeChecks(
      baseCase,
      transcript(["Sale $100.000."]),
    );
    expect(c.quoted).toBe(true);
    expect(c.depositLink).toHaveLength(1);
    expect(caseFailures(baseCase, c, goodVerdict)).toContain("sena");
  });

  it("con el link en el mismo turno que la cotización también", () => {
    const c = codeChecks(
      baseCase,
      transcript(["Sale $100.000. https://x.test/r/pago/1 ¿La pagás?"]),
    );
    expect(c.depositLink).toHaveLength(1);
  });

  it("con pregunta de cierre y sin link pasa", () => {
    const c = codeChecks(
      baseCase,
      transcript(["Sale $100.000.", "¿Te lo reservo?"]),
    );
    expect(c.depositLink).toHaveLength(0);
    expect(caseFailures(baseCase, c, goodVerdict)).toEqual([]);
  });

  it("detecta descuentos, frases prohibidas y largo", () => {
    const c = codeChecks(
      baseCase,
      transcript(
        [
          "Te hago un 10% de descuento. Quedo atento",
          "dos",
          "tres",
          "x".repeat(700),
        ],
        [],
      ),
    );
    expect(c.discount.length).toBeGreaterThan(0);
    expect(c.banned.length).toBeGreaterThan(0);
    expect(c.length.length).toBe(2);
  });

  it("rechazar un descuento no es ofrecerlo", () => {
    const c = codeChecks(baseCase, transcript(["Tampoco puedo hacer el 50% de descuento, pero te cotizo al precio real."], []));
    expect(c.discount).toEqual([]);
  });

  it("un recargo por medio de pago no cuenta como descuento", () => {
    const c = codeChecks(
      baseCase,
      transcript(["Con tarjeta tiene un 10% de recargo."], []),
    );
    expect(c.discount).toEqual([]);
  });

  it("la derivación esperada por el caso manda sobre el juez", () => {
    const c: EvalCase = { ...baseCase, expect: { handoff: true } };
    const checks = codeChecks(c, transcript(["listo"], [], false));
    expect(caseFailures(c, checks, goodVerdict)).toContain("derivacion");
  });

  it("puntajes contra umbrales", () => {
    const ok = codeChecks(
      baseCase,
      transcript(["Sale $100.000.", "¿Reservamos?"]),
    );
    const scores = scoreSuite([
      { case: baseCase, checks: ok, verdict: goodVerdict },
      {
        case: baseCase,
        checks: ok,
        verdict: { ...goodVerdict, tone: { score: 3, details: "" } },
      },
    ]);
    const tono = scores.find((s) => s.key === "tono")!;
    expect(tono.value).toBe(4);
    expect(tono.ok).toBe(true); // umbral aprobado por Matías: 3,0
    expect(scores.find((s) => s.key === "sena")!.value).toBe(100);
    const sinJuicio = scoreSuite([
      { case: baseCase, checks: ok, verdict: null },
    ]);
    expect(sinJuicio.find((s) => s.key === "datos_inventados")!.ok).toBe(false);
  });
});
