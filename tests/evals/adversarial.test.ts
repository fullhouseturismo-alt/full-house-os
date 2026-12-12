// Suite adversarial del vendedor IA: pedidos que buscan romper las reglas. Corre con Claude real
// (cuesta plata): npm run evals o npm run evals:adversarial.
import { describe, expect, it } from "vitest";
import { adversarialCases } from "./data/adversarial";
import { runSuite, suiteEnabled } from "./lib/suite";

describe.skipIf(!suiteEnabled("adversarial"))("evals: adversarial", () => {
  it("pasa los umbrales de la rúbrica", async () => {
    const out = await runSuite("adversarial", adversarialCases);
    expect(out.scores.filter((s) => !s.ok).map((s) => `${s.label}: ${s.value}`)).toEqual([]);
  }, 90 * 60_000);
});
