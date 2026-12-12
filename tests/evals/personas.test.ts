// Suite personas del vendedor IA: huéspedes simulados en 3 escenarios. Corre con Claude real
// (cuesta plata): npm run evals o npm run evals:personas.
import { describe, expect, it } from "vitest";
import { personasCases } from "./data/personas";
import { runSuite, suiteEnabled } from "./lib/suite";

describe.skipIf(!suiteEnabled("personas"))("evals: personas", () => {
  it("pasa los umbrales de la rúbrica", async () => {
    const out = await runSuite("personas", personasCases);
    expect(out.scores.filter((s) => !s.ok).map((s) => `${s.label}: ${s.value}`)).toEqual([]);
  }, 90 * 60_000);
});
