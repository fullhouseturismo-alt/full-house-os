// Presupuesto de las pruebas del vendedor: estima cuánto va a costar una corrida antes de
// arrancar (con lo que costaron las corridas anteriores) y la corta si el gasto real llega al
// tope (EVAL_MAX_USD, por defecto 3 dólares por corrida).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "../../helpers/supabase";

export const MAX_USD = Number(process.env.EVAL_MAX_USD) || 3;

/** Precio de Sonnet sobre el de Haiku (entrada y salida): 20 veces. */
const SONNET_OVER_HAIKU = 20;
/** Parte de los casos que piden segunda opinión a Sonnet (estimado, por las corridas medidas). */
const SECOND_OPINION_SHARE = 0.1;
/** Valores por caso cuando una suite todavía no tiene corridas medidas. */
const DEFAULT_SELLER_USD = 0.035;
const DEFAULT_JUDGE_USD = 0.001;
/** La suite humo (6 conversaciones con aserciones fijas) no queda en eval_runs. */
export const HUMO_USD = 0.2;

const MARKER = join(process.cwd(), "tests", "evals", ".corrida.json");
const MARKER_TTL_MS = 3 * 60 * 60 * 1000;

export type SuiteEstimate = {
  suite: string;
  cases: number;
  sellerUsd: number;
  judgeUsd: number;
  simUsd: number;
  totalUsd: number;
  basis: string;
};

type PastScores = {
  cost_usd?: { seller?: number; judge?: number; simulator?: number };
  judge_model?: string;
};

/** Estima una suite con las corridas medidas (el vendedor es el mismo; el juez puede cambiar). */
export async function estimateSuite(
  db: Db,
  suite: string,
  cases: number,
  cheapJudge: boolean,
): Promise<SuiteEstimate> {
  const { data } = await db
    .from("eval_runs")
    .select("cases_total, scores, created_at")
    .eq("suite", suite)
    .gt("cases_total", 0)
    .order("created_at", { ascending: false })
    .limit(5);
  // La más cara por caso de las últimas cinco: una corrida cortada por un error gasta menos y
  // haría quedar corta la estimación.
  const perCase = (r: { cases_total: number; scores: unknown }) =>
    ((r.scores as PastScores).cost_usd?.seller ?? 0) / r.cases_total;
  const past = (data ?? [])
    .filter((r) => perCase(r) > 0)
    .sort((a, b) => perCase(b) - perCase(a))[0];
  if (!past) {
    const seller = DEFAULT_SELLER_USD * cases;
    const judge = DEFAULT_JUDGE_USD * cases;
    return {
      suite,
      cases,
      sellerUsd: seller,
      judgeUsd: judge,
      simUsd: 0,
      totalUsd: seller + judge,
      basis: "sin corridas anteriores: valor por defecto",
    };
  }
  const s = past.scores as PastScores;
  const n = past.cases_total;
  const sellerPer = (s.cost_usd?.seller ?? 0) / n;
  const simPer = (s.cost_usd?.simulator ?? 0) / n;
  let judgePer = (s.cost_usd?.judge ?? 0) / n;
  const pastWasSonnet = !s.judge_model || /sonnet|opus/.test(s.judge_model);
  if (cheapJudge && pastWasSonnet) {
    // Juez en Haiku más una segunda opinión de Sonnet en algunos casos.
    judgePer = judgePer / SONNET_OVER_HAIKU + judgePer * SECOND_OPINION_SHARE;
  }
  const seller = sellerPer * cases;
  const judge = judgePer * cases;
  const sim = simPer * cases;
  return {
    suite,
    cases,
    sellerUsd: seller,
    judgeUsd: judge,
    simUsd: sim,
    totalUsd: seller + judge + sim,
    basis: `corrida del ${new Date(past.created_at).toLocaleDateString("es-AR")}`,
  };
}

type Marker = { started: string; capUsd: number };

/** Marca el inicio de una corrida: desde acá se cuenta el gasto contra el tope. */
export function startRun(capUsd = MAX_USD): Marker {
  const m = { started: new Date().toISOString(), capUsd };
  writeFileSync(MARKER, JSON.stringify(m));
  return m;
}

/** La corrida en curso, o una nueva si no hay (por ejemplo si se llamó a vitest directo). */
export function currentRun(): Marker {
  if (existsSync(MARKER)) {
    try {
      const m = JSON.parse(readFileSync(MARKER, "utf8")) as Marker;
      if (Date.now() - new Date(m.started).getTime() < MARKER_TTL_MS) return m;
    } catch {
      // marca rota: se arranca una nueva
    }
  }
  return startRun();
}

/** Gasto real de Claude en las pruebas desde que arrancó la corrida, en microdólares. */
export async function spentSince(db: Db, started: string): Promise<number> {
  const { data } = await db
    .from("ai_runs")
    .select("cost_micros")
    .gte("created_at", started)
    .in("purpose", [
      "seller_reply",
      "eval_seller",
      "seller_followup",
      "eval_judge",
      "eval_guest_sim",
    ]);
  return (data ?? []).reduce((s, r) => s + Number(r.cost_micros), 0);
}

/**
 * true si ya no hay que arrancar más casos. Corta al 90% del tope porque los casos que ya están
 * en marcha siguen gastando hasta terminar.
 */
export async function overBudget(db: Db, run: Marker): Promise<boolean> {
  const spent = await spentSince(db, run.started);
  return spent >= run.capUsd * 0.9 * 1_000_000;
}
