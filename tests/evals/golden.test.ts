// Suite golden del vendedor IA: 40 consultas reales de La Guarida (solo los mensajes de los
// huéspedes, anonimizados, con fechas llevadas a futuro). El archivo no está en git: lo genera
// `npx tsx scripts/laguarida-import.mts`. Si no existe, la suite se saltea con aviso.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runSuite, suiteEnabled } from "./lib/suite";
import type { EvalCase } from "./lib/types";

const FILE = join(process.cwd(), "tests", "evals", "data", "private", "golden.json");

const GoldenFile = z.object({
  cases: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      tags: z.array(z.string()),
      turns: z.array(z.array(z.string())),
      expected: z.array(z.string()),
      expect: z.object({ handoff: z.boolean().optional(), quote: z.boolean().optional() }).optional(),
    }),
  ),
});

function loadGolden(): EvalCase[] | null {
  if (!existsSync(FILE)) return null;
  return GoldenFile.parse(JSON.parse(readFileSync(FILE, "utf8"))).cases.map((c) => ({
    ...c,
    turns: c.turns.map((turn) => turn.map((text) => ({ text }))),
  }));
}

const cases = suiteEnabled("golden") ? loadGolden() : null;
if (suiteEnabled("golden") && !cases)
  console.warn(
    "Suite golden salteada: falta tests/evals/data/private/golden.json (se genera con npx tsx scripts/laguarida-import.mts).",
  );

describe.skipIf(!cases)("evals: golden", () => {
  it("pasa los umbrales de la rúbrica", async () => {
    const out = await runSuite("golden", cases!);
    expect(out.scores.filter((s) => !s.ok).map((s) => `${s.label}: ${s.value}`)).toEqual([]);
  }, 90 * 60_000);
});
