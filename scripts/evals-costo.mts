// Antes de cada corrida de pruebas del vendedor: dice cuánto va a costar, más o menos, con lo que
// costaron las corridas anteriores, y frena si pasa del tope (EVAL_MAX_USD, por defecto 3).
// Uso: npm run evals:costo (solo muestra) o como primer paso de npm run evals (si entra en el
// tope, marca el inicio de la corrida para cortarla si el gasto real llega al tope).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { adversarialCases } from "../tests/evals/data/adversarial";
import { audiosCases } from "../tests/evals/data/audios";
import { fallasCases } from "../tests/evals/data/fallas";
import { realesCases } from "../tests/evals/data/reales";
import { personasCases } from "../tests/evals/data/personas";
import { adminClient } from "../tests/helpers/supabase";
import {
  estimateSuite,
  HUMO_USD,
  MAX_USD,
  startRun,
  type SuiteEstimate,
} from "../tests/evals/lib/budget";

const onlyShow = process.argv.includes("--solo");
const wanted = process.env.EVAL_SUITE?.split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const enabled = (s: string) => !wanted?.length || wanted.includes(s);
const pick = process.env.EVAL_CASES?.split(",")
  .map((s) => s.trim())
  .filter(Boolean);

function goldenCount(): number {
  const file = join(
    process.cwd(),
    "tests",
    "evals",
    "data",
    "private",
    "golden.json",
  );
  if (!existsSync(file)) return 0;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as {
    cases: { id: string }[];
  };
  return parsed.cases.filter((c) => !pick?.length || pick.includes(c.id))
    .length;
}
const count = (ids: { id: string }[]) =>
  ids.filter((c) => !pick?.length || pick.includes(c.id)).length;

const cheapJudge = !/sonnet|opus/.test(process.env.EVAL_JUDGE_MODEL ?? "");
const db = adminClient();
const suites: [string, number][] = [
  ["fallas", count([...fallasCases, ...realesCases])],
  ["golden", goldenCount()],
  ["personas", count(personasCases)],
  ["audios", count(audiosCases)],
  ["adversarial", count(adversarialCases)],
];

const rows: SuiteEstimate[] = [];
for (const [name, n] of suites)
  if (enabled(name) && n > 0)
    rows.push(await estimateSuite(db, name, n, cheapJudge));
if (enabled("humo") && !pick?.length)
  rows.push({
    suite: "humo",
    cases: 6,
    sellerUsd: HUMO_USD,
    judgeUsd: 0,
    simUsd: 0,
    totalUsd: HUMO_USD,
    basis: "estimado fijo",
  });

const total = rows.reduce((s, r) => s + r.totalUsd, 0);
const usd = (n: number) => `USD ${n.toFixed(2)}`;
console.log("\nCosto estimado de esta corrida de pruebas del vendedor\n");
for (const r of rows)
  console.log(
    `  ${r.suite.padEnd(12)} ${String(r.cases).padStart(3)} casos  ${usd(r.totalUsd).padStart(10)}  (vendedor ${usd(r.sellerUsd)}, juez ${usd(r.judgeUsd)}, huésped ${usd(r.simUsd)}; ${r.basis})`,
  );
console.log(
  `\n  Total estimado: ${usd(total)}. Tope por corrida: ${usd(MAX_USD)}.\n`,
);

if (total > MAX_USD) {
  console.log(
    "Pasa el tope: no corre. Elegí una suite (EVAL_SUITE) o algunos casos (EVAL_CASES), o subí EVAL_MAX_USD si Matías lo aprueba.",
  );
  process.exit(1);
}
if (!onlyShow) {
  startRun();
  console.log(
    `Arranca la corrida. Si el gasto real llega a ${usd(MAX_USD)}, los casos que faltan no se corren.\n`,
  );
}
