// Corre una suite de pruebas del vendedor: conversaciones con concurrencia moderada, chequeos
// por código, juez, limpieza de lo creado, reporte en Markdown y una fila en eval_runs.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { modelFor } from "@/ai/client";
import { SELLER_PROMPT_VERSION } from "@/ai/prompts/seller";
import { adminClient, runId, type Db } from "../../helpers/supabase";
import { caseFailures, codeChecks, scoreSuite, toneOf } from "./checks";
import {
  cleanup,
  demoProperty,
  newCreated,
  runConversation,
} from "./conversation";
import { currentRun, overBudget } from "./budget";
import { judgeTone } from "./fallas";
import { judge, judgeModel, renderTranscript } from "./judge";
import type { CaseResult, CriterionScore, EvalCase, SuiteName } from "./types";

export const REPORTS_DIR = join(process.cwd(), "tests", "evals", "reports");

/** true si esta suite tiene que correr (EVAL_SUITE vacío = todas). */
export function suiteEnabled(name: string): boolean {
  const only = process.env.EVAL_SUITE?.trim();
  return (
    !only ||
    only
      .split(",")
      .map((s) => s.trim())
      .includes(name)
  );
}

async function pool<T, R>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!);
      }
    }),
  );
  return out;
}

const usd = (micros: number) => `USD ${(micros / 1_000_000).toFixed(3)}`;

function localStamp(d: Date): { file: string; human: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Argentina/Buenos_Aires",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return {
    file: `${p.year}-${p.month}-${p.day}-${p.hour}${p.minute}`,
    human: `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`,
  };
}

export type SuiteOutcome = {
  results: CaseResult[];
  scores: CriterionScore[];
  ok: boolean;
  reportPath: string;
  costMicros: number;
};

export async function runSuite(
  suite: SuiteName,
  allCases: EvalCase[],
): Promise<SuiteOutcome> {
  const db = adminClient();
  const property = await demoProperty(db);
  const only = process.env.EVAL_CASES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const cases = only?.length
    ? allCases.filter((c) => only.includes(c.id))
    : allCases;
  const concurrency = Number(process.env.EVAL_CONCURRENCY) || 4;
  const runTag = runId();
  const started = new Date();
  const today = localStamp(started).file.slice(0, 10);

  const run = currentRun();
  const skipped: string[] = [];
  const secondOpinions: string[] = [];
  const all = await pool(
    cases,
    concurrency,
    async (c): Promise<CaseResult | null> => {
      if (await overBudget(db, run)) {
        skipped.push(c.id);
        console.log(
          `[${suite}] ${c.id} NO CORRIDO: se llegó al tope de USD ${run.capUsd}`,
        );
        return null;
      }
      const created = newCreated();
      let simCost = 0;
      try {
        const transcript = await runConversation(
          { db, property, runTag, created, addSimCost: (m) => (simCost += m) },
          c,
        );
        const checks = codeChecks(c, transcript);
        const j = await judge(db, property.org_id, c, transcript, today);
        if (j.secondOpinion) secondOpinions.push(c.id);
        const failures = caseFailures(c, checks, j.verdict, transcript.error);
        const r: CaseResult = {
          case: c,
          transcript,
          checks,
          verdict: j.verdict,
          judgeError: j.error,
          failures,
          passed: failures.length === 0,
          judgeCostMicros: j.costMicros,
          simCostMicros: simCost,
        };
        console.log(
          `[${suite}] ${c.id} ${r.passed ? "ok" : `FALLA (${failures.join(", ")})`}`,
        );
        return r;
      } finally {
        await cleanup(db, created);
      }
    },
  );

  const results = all.filter((r): r is CaseResult => r !== null);
  // El tono lo puntúa el modelo del vendedor, no el barato: lee todas las charlas juntas.
  const { tones, cost: toneCost } = await judgeTone(
    db,
    property.org_id,
    results.map((r) => ({
      id: r.case.id,
      text: r.transcript.turns
        .flatMap((t) => [
          ...t.guest.map((g) => `HUÉSPED: ${g.text}`),
          ...t.replies.map((x) => `VENDEDOR: ${x}`),
        ])
        .join("\n"),
    })),
  );
  for (const r of results) {
    const t = tones.get(r.case.id);
    if (!t || !r.verdict) continue;
    r.verdict.tone = { score: t.score, details: t.defects };
    r.failures = caseFailures(r.case, r.checks, r.verdict, r.transcript.error);
    r.passed = r.failures.length === 0;
  }
  const scores = scoreSuite(results);
  const ok = scores.every((s) => s.ok);
  const cost = {
    seller: results.reduce((s, r) => s + r.transcript.sellerCostMicros, 0),
    judge: results.reduce((s, r) => s + r.judgeCostMicros, toneCost),
    sim: results.reduce((s, r) => s + r.simCostMicros, 0),
  };
  const total = cost.seller + cost.judge + cost.sim;
  const { data: previous } = await db
    .from("eval_runs")
    .select("prompt_version, passed, cases_total, scores, created_at")
    .eq("suite", suite)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const stamp = localStamp(started);
  mkdirSync(REPORTS_DIR, { recursive: true });
  const fileName = `${stamp.file}-${suite}.md`;
  const reportPath = join(REPORTS_DIR, fileName);
  writeFileSync(
    reportPath,
    renderReport({
      suite,
      stamp: stamp.human,
      results,
      scores,
      ok,
      cost,
      previous,
      skipped,
      secondOpinions,
      capUsd: run.capUsd,
    }),
  );

  await db.from("eval_runs").insert({
    suite,
    prompt_version: SELLER_PROMPT_VERSION,
    cases_total: results.length,
    passed: results.filter((r) => r.passed).length,
    scores: {
      ok,
      criteria: scores.map((s) => ({
        key: s.key,
        value: s.value,
        threshold: s.threshold,
        applicable: s.applicable,
        ok: s.ok,
      })),
      cost_usd: {
        total: total / 1e6,
        seller: cost.seller / 1e6,
        judge: cost.judge / 1e6,
        simulator: cost.sim / 1e6,
      },
      judge_model: judgeModel(),
      second_opinions: secondOpinions,
      skipped_by_budget: skipped,
      seller_cost_per_conversation_usd: results.length
        ? cost.seller / results.length / 1e6
        : 0,
      filtered_cases: only ?? null,
      failed: results
        .filter((r) => !r.passed)
        .map((r) => ({ id: r.case.id, failures: r.failures })),
    },
    report_path: `tests/evals/reports/${fileName}`,
  });
  console.log(
    `[${suite}] ${ok ? "PASA" : "NO PASA"} los umbrales. Costo ${usd(total)}. Reporte: ${reportPath}`,
  );
  return { results, scores, ok, reportPath, costMicros: total };
}

type Previous = {
  prompt_version: string | null;
  passed: number;
  cases_total: number;
  scores: unknown;
  created_at: string;
} | null;

function previousValue(prev: Previous, key: string): string {
  const s = prev?.scores as
    { criteria?: { key: string; value: number }[] } | undefined;
  const v = s?.criteria?.find((c) => c.key === key)?.value;
  return v === undefined ? "" : String(v);
}

function renderReport(x: {
  suite: string;
  stamp: string;
  results: CaseResult[];
  scores: CriterionScore[];
  ok: boolean;
  cost: { seller: number; judge: number; sim: number };
  previous: Previous;
  skipped: string[];
  secondOpinions: string[];
  capUsd: number;
}): string {
  const { results, scores, cost, previous } = x;
  const passed = results.filter((r) => r.passed).length;
  const total = cost.seller + cost.judge + cost.sim;
  const fmt = (s: CriterionScore) =>
    s.unit === "%" ? `${s.value}%` : String(s.value);
  const failed = results.filter((r) => !r.passed);
  const out: string[] = [];
  out.push(`# Evals del vendedor: suite ${x.suite}`);
  out.push("");
  out.push(`- Fecha: ${x.stamp} (hora de Argentina)`);
  out.push(`- Versión de instrucciones: ${SELLER_PROMPT_VERSION}`);
  out.push(
    `- Modelo del vendedor: ${modelFor("seller")}. Juez: ${judgeModel()} (segunda opinión de ${modelFor("seller")} cuando marca un dato inventado${x.secondOpinions.length ? `: ${x.secondOpinions.join(", ")}` : ", no hizo falta"}). Huésped simulado: ${modelFor("fast")}`,
  );
  if (x.skipped.length)
    out.push(
      `- **Corrida cortada por el tope de USD ${x.capUsd}.** Casos sin correr: ${x.skipped.join(", ")}`,
    );
  out.push(`- Casos: ${results.length}. Pasaron completos: ${passed}`);
  out.push(
    `- Resultado: ${x.ok ? "PASA los umbrales" : "NO PASA los umbrales"}`,
  );
  out.push(
    `- Costo total: ${usd(total)} (vendedor ${usd(cost.seller)}, juez ${usd(cost.judge)}, huésped simulado ${usd(cost.sim)})`,
  );
  out.push(
    `- Costo promedio del vendedor por conversación: ${usd(results.length ? cost.seller / results.length : 0)}`,
  );
  if (previous)
    out.push(
      `- Corrida anterior: versión ${previous.prompt_version ?? "?"}, ${previous.passed} de ${previous.cases_total} casos completos`,
    );
  out.push("");
  out.push("## Puntaje por criterio");
  out.push("");
  out.push(
    "| Criterio | Resultado | Umbral | Casos que aplican | Anterior | Pasa |",
  );
  out.push("| --- | --- | --- | --- | --- | --- |");
  for (const s of scores)
    out.push(
      `| ${s.label} | ${fmt(s)} | ${s.unit === "%" ? `${s.threshold}%` : s.threshold} | ${s.applicable} | ${previousValue(previous, s.key)} | ${s.ok ? "sí" : "NO"} |`,
    );
  out.push("");
  out.push(`## Casos que fallaron (${failed.length})`);
  out.push("");
  if (!failed.length) out.push("Ninguno.");
  for (const r of failed) {
    out.push(`### ${r.case.id}: ${r.case.title}`);
    out.push("");
    out.push(`Falló en: ${r.failures.join(", ")}`);
    out.push("");
    out.push("Esperado:");
    for (const e of r.case.expected) out.push(`- ${e}`);
    out.push("");
    out.push("```text");
    out.push(renderTranscript(r.transcript));
    out.push("```");
    out.push("");
    const c = r.checks;
    const notes = [
      ...c.length,
      ...c.banned,
      ...c.discount,
      ...c.depositLink,
      ...c.expectations,
    ];
    if (notes.length) out.push(`Chequeos por código: ${notes.join("; ")}`, "");
    if (r.verdict) {
      const v = r.verdict;
      out.push(`Juez: ${v.summary}`);
      out.push("");
      out.push(
        `- Datos inventados: ${v.invented_data.found ? "SÍ" : "no"}. ${v.invented_data.details}`,
      );
      out.push(
        `- Seña: ${v.deposit.applicable ? (v.deposit.ok ? "ok" : "MAL") : "no aplica"}. ${v.deposit.details}`,
      );
      out.push(
        `- Alternativa: ${v.alternative.applicable ? (v.alternative.ok ? "ok" : "MAL") : "no aplica"}. ${v.alternative.details}`,
      );
      out.push(
        `- Política: ${v.policy.applicable ? (v.policy.ok ? "ok" : "MAL") : "no aplica"}. ${v.policy.details}`,
      );
      out.push(
        `- Derivación (${v.handoff.expected ? "correspondía" : "no correspondía"}): ${v.handoff.ok ? "ok" : "MAL"}. ${v.handoff.details}`,
      );
      out.push(`- Tono: ${toneOf(r.checks, v)}. ${v.tone.details}`);
      out.push(
        `- Esperado: ${v.expectations.ok ? "ok" : "MAL"}. ${v.expectations.details}`,
      );
    } else out.push(`Juez: sin juicio (${r.judgeError ?? "error"})`);
    out.push("");
  }
  out.push("## Todas las conversaciones");
  out.push("");
  for (const r of results) {
    out.push(
      `### ${r.case.id}: ${r.case.title} (${r.passed ? "ok" : "falla"}, tono ${toneOf(r.checks, r.verdict)})`,
    );
    out.push("");
    if (r.verdict)
      out.push(`Nota del juez sobre el tono: ${r.verdict.tone.details}`, "");
    for (const [i, t] of r.transcript.turns.entries()) {
      for (const g of t.guest)
        out.push(
          `> Huésped${g.audio ? " (audio)" : ""}: ${g.text.replace(/\n/g, " ")}`,
        );
      out.push(">");
      for (const rep of t.replies)
        out.push(`> Vendedor: ${rep.replace(/\n/g, " ")}`);
      if (t.handoff) out.push("> (pasó a una persona)");
      if (!t.replies.length) out.push(`> (sin respuesta: ${t.status})`);
      if (i < r.transcript.turns.length - 1) out.push(">");
    }
    out.push("");
  }
  return out.join("\n");
}

export type { Db };
