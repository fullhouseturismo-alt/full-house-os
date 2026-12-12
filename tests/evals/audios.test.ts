// Suite audios del vendedor IA: audios transcriptos con fechas coloquiales. Corre con Claude real
// (cuesta plata): npm run evals o npm run evals:audios.
import { describe, expect, it } from "vitest";
import { audiosCases } from "./data/audios";
import { runSuite, suiteEnabled } from "./lib/suite";

describe.skipIf(!suiteEnabled("audios"))("evals: audios", () => {
  it("pasa los umbrales de la rúbrica", async () => {
    const out = await runSuite("audios", audiosCases);
    expect(out.scores.filter((s) => !s.ok).map((s) => `${s.label}: ${s.value}`)).toEqual([]);
  }, 90 * 60_000);
});
