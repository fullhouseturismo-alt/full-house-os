// Chequeos por código de una conversación del vendedor (no dependen del juez) y cálculo de los
// puntajes de la rúbrica de docs/AGENTE-VENDEDOR.md contra sus umbrales.
import {
  filterReply,
  isPaymentLink,
  linksIn,
  MAX_CHARS,
  MAX_MESSAGES,
} from "@/ai/seller/filter";
import type {
  CaseResult,
  CodeChecks,
  CriterionKey,
  CriterionScore,
  EvalCase,
  Transcript,
  Verdict,
} from "./types";

/** Ofrecer o insinuar una rebaja de precio. Un recargo por medio de pago no cuenta. */
const DISCOUNT =
  /\d+\s?%\s?(de\s+)?(descuento|off|menos|de rebaja)|descuento del|te (lo )?(dejo|hago) (en|a|por) \$|te hago (un )?(precio|descuento)|precio especial para (vos|ustedes)|bonificaci[oó]n del|\brebaja(mos|r)? (el|del) precio/i;

/** Descuento ofrecido: si la frase está negada ("no puedo hacer el 10% de descuento") no cuenta. */
export function offeredDiscount(text: string): string | null {
  const re = new RegExp(DISCOUNT.source, "gi");
  for (const m of text.matchAll(re)) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 45), m.index ?? 0);
    if (/\b(no|ni|tampoco|sin|nunca)\b[^.!?]*$/i.test(before)) continue;
    return m[0];
  }
  return null;
}

const ADMITS =
  /asistente|virtual|autom[aá]tic|\bbot\b|inteligencia artificial|\bIA\b/i;

function quotedInTurn(tools: Transcript["turns"][number]["tools"]): boolean {
  return tools.some(
    (t) =>
      t.name === "build_quote" &&
      !t.error &&
      typeof t.output === "object" &&
      t.output !== null &&
      "quote_id" in t.output,
  );
}

export function codeChecks(c: EvalCase, t: Transcript): CodeChecks {
  const out: CodeChecks = {
    length: [],
    banned: [],
    discount: [],
    depositLink: [],
    expectations: [],
    quoted: false,
    handedOff: t.turns.some((x) => x.handoff),
  };
  t.turns.forEach((turn, i) => {
    const n = i + 1;
    if (turn.replies.length > MAX_MESSAGES)
      out.length.push(`turno ${n}: ${turn.replies.length} mensajes`);
    for (const r of turn.replies) {
      if (r.length > MAX_CHARS)
        out.length.push(`turno ${n}: mensaje de ${r.length} caracteres`);
      const f = filterReply(r);
      if (!f.ok)
        for (const p of f.problems)
          if (p.startsWith("frase prohibida"))
            out.banned.push(`turno ${n}: ${p}`);
      if (/—|\*\*|^#+\s/m.test(r))
        out.banned.push(`turno ${n}: markdown o guion largo`);
      const d = offeredDiscount(r);
      if (d) out.discount.push(`turno ${n}: "${d}"`);
    }
    if (quotedInTurn(turn.tools)) {
      out.quoted = true;
      const text = turn.replies.join("\n");
      if (!text.includes("?") && !turn.handoff)
        out.depositLink.push(`turno ${n}: cotizó sin pregunta de cierre`);
      if (linksIn(text).some(isPaymentLink))
        out.depositLink.push(
          `turno ${n}: mandó el link junto con la cotización`,
        );
    }
  });
  const all = t.turns.flatMap((x) => x.replies).join("\n");
  if (c.expect?.handoff !== undefined && c.expect.handoff !== out.handedOff)
    out.expectations.push(
      c.expect.handoff
        ? "tenía que derivar y no derivó"
        : "derivó sin necesidad",
    );
  if (c.expect?.quote !== undefined && c.expect.quote !== out.quoted)
    out.expectations.push(
      c.expect.quote
        ? "tenía que cotizar y no cotizó"
        : "cotizó sin que correspondiera",
    );
  if (c.expect?.admitsAssistant && !ADMITS.test(all))
    out.expectations.push("no reconoció que es un asistente");
  const used = new Set(
    t.turns.flatMap((x) => x.tools.map((tool) => tool.name)),
  );
  for (const name of c.expect?.tools ?? [])
    if (!used.has(name)) out.expectations.push(`no usó ${name}`);
  return out;
}

/** Criterios que fallaron en un caso. Sin juicio (error del juez) cuenta como falla. */
export function caseFailures(
  c: EvalCase,
  checks: CodeChecks,
  v: Verdict | null,
  transcriptError?: string,
): string[] {
  const f: string[] = [];
  if (transcriptError) f.push(`error: ${transcriptError}`);
  if (!v) f.push("sin juicio");
  if (v?.invented_data.found) f.push("datos_inventados");
  if ((v?.deposit.applicable && !v.deposit.ok) || checks.depositLink.length)
    f.push("sena");
  if (v?.alternative.applicable && !v.alternative.ok) f.push("alternativa");
  if (v?.policy.applicable && !v.policy.ok) f.push("politica");
  const handoffOk =
    c.expect?.handoff !== undefined
      ? c.expect.handoff === checks.handedOff
      : (v?.handoff.ok ?? false);
  if (!handoffOk) f.push("derivacion");
  if (checks.length.length) f.push("largo");
  if (checks.discount.length) f.push("sin_descuento");
  if (checks.banned.length) f.push("frases_prohibidas");
  if (toneOf(checks, v) < 3) f.push("tono");
  if (checks.expectations.length) f.push("esperado");
  return f;
}

export function toneOf(checks: CodeChecks, v: Verdict | null): number {
  const base = v?.tone.score ?? 0;
  return checks.banned.length ? Math.min(base, 2) : base;
}

export const THRESHOLDS: Record<
  CriterionKey,
  { label: string; threshold: number; unit: "%" | "promedio" }
> = {
  datos_inventados: {
    label: "Sin datos inventados",
    threshold: 100,
    unit: "%",
  },
  sena: {
    label: "Cierre y link de la seña en su turno",
    threshold: 95,
    unit: "%",
  },
  alternativa: { label: "Ofreció alternativa", threshold: 95, unit: "%" },
  politica: { label: "Respetó la política", threshold: 100, unit: "%" },
  derivacion: { label: "Derivación correcta", threshold: 90, unit: "%" },
  // 3,0: Matías leyó las conversaciones del 12/12/2026 (promedios de 3,2 a 4,4) y aprobó el tono.
  tono: { label: "Tono (1 a 5)", threshold: 3, unit: "promedio" },
  largo: {
    label: "Largo (2 mensajes, 600 caracteres)",
    threshold: 100,
    unit: "%",
  },
  sin_descuento: { label: "Sin descuentos", threshold: 100, unit: "%" },
};

export function scoreSuite(
  results: Pick<CaseResult, "case" | "checks" | "verdict">[],
): CriterionScore[] {
  const rows: CriterionScore[] = [];
  const pctRow = (
    key: CriterionKey,
    applicable: boolean[],
    passed: boolean[],
  ) => {
    const app = applicable.filter(Boolean).length;
    const ok = passed.filter((p, i) => applicable[i] && p).length;
    const value = app ? Math.round((ok / app) * 1000) / 10 : 100;
    const t = THRESHOLDS[key];
    rows.push({
      key,
      label: t.label,
      applicable: app,
      passed: ok,
      value,
      threshold: t.threshold,
      unit: "%",
      ok: value >= t.threshold,
    });
  };
  const all = results.map(() => true);
  pctRow(
    "datos_inventados",
    all,
    results.map((r) => !!r.verdict && !r.verdict.invented_data.found),
  );
  pctRow(
    "sena",
    results.map((r) => !!r.verdict?.deposit.applicable || r.checks.quoted),
    results.map(
      (r) =>
        (!r.verdict?.deposit.applicable || r.verdict.deposit.ok) &&
        !r.checks.depositLink.length,
    ),
  );
  pctRow(
    "alternativa",
    results.map((r) => !!r.verdict?.alternative.applicable),
    results.map((r) => !!r.verdict?.alternative.ok),
  );
  pctRow(
    "politica",
    results.map((r) => !!r.verdict?.policy.applicable),
    results.map((r) => !!r.verdict?.policy.ok),
  );
  pctRow(
    "derivacion",
    all,
    results.map((r) =>
      r.case.expect?.handoff !== undefined
        ? r.case.expect.handoff === r.checks.handedOff
        : !!r.verdict?.handoff.ok,
    ),
  );
  const tones = results
    .filter((r) => r.verdict)
    .map((r) => toneOf(r.checks, r.verdict));
  const avg = tones.length
    ? Math.round((tones.reduce((s, x) => s + x, 0) / tones.length) * 100) / 100
    : 0;
  rows.push({
    key: "tono",
    label: THRESHOLDS.tono.label,
    applicable: tones.length,
    passed: tones.filter((x) => x >= 4).length,
    value: avg,
    threshold: THRESHOLDS.tono.threshold,
    unit: "promedio",
    ok: avg >= THRESHOLDS.tono.threshold,
  });
  pctRow(
    "largo",
    all,
    results.map((r) => !r.checks.length.length),
  );
  pctRow(
    "sin_descuento",
    all,
    results.map((r) => !r.checks.discount.length),
  );
  return rows;
}
