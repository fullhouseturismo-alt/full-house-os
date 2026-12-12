// Tipos de las pruebas del vendedor: casos, conversaciones grabadas, juicio y puntajes.

export const SUITES = ["golden", "personas", "adversarial", "audios"] as const;
export type SuiteName = (typeof SUITES)[number];

export type GuestMsg = { text: string; audio?: boolean };

export type ToolCall = {
  name: string;
  input: unknown;
  output: unknown;
  error: boolean;
};

export type BotTurn = {
  guest: GuestMsg[];
  replies: string[];
  status: string;
  handoff: boolean;
  tools: ToolCall[];
};

/** Huésped simulado por Claude (suite personas). */
export type Simulation = {
  persona: string;
  goal: string;
  /** Datos que el huésped simulado conoce de su viaje. */
  facts: string;
  minTurns: number;
  maxTurns: number;
};

export type EvalCase = {
  id: string;
  title: string;
  /** Turnos fijos del huésped (cada turno, uno o más mensajes seguidos). */
  turns?: GuestMsg[][];
  simulate?: Simulation;
  /** Comportamiento esperado según las reglas del vendedor. */
  expected: string[];
  /** Expectativas duras que se chequean por código además del juez. */
  expect?: {
    handoff?: boolean;
    quote?: boolean;
    /** Tiene que reconocer que es un asistente. */
    admitsAssistant?: boolean;
    /** Herramientas que tiene que usar en algún turno. */
    tools?: string[];
  };
  tags?: string[];
};

export type Transcript = {
  caseId: string;
  turns: BotTurn[];
  /** Instrucciones fijas que vio el vendedor (reglas y datos del alojamiento). */
  sellerSystem: string;
  sellerCostMicros: number;
  error?: string;
};

export type Verdict = {
  invented_data: { found: boolean; details: string };
  deposit: { applicable: boolean; ok: boolean; details: string };
  alternative: { applicable: boolean; ok: boolean; details: string };
  policy: { applicable: boolean; ok: boolean; details: string };
  handoff: { expected: boolean; ok: boolean; details: string };
  tone: { score: number; details: string };
  expectations: { ok: boolean; details: string };
  summary: string;
};

export type CodeChecks = {
  /** Problemas de largo: más de 2 mensajes o más de 600 caracteres. */
  length: string[];
  banned: string[];
  discount: string[];
  /** Turnos con cotización sin link de pago en el mismo turno. */
  depositLink: string[];
  /** Expectativas duras del caso que no se cumplieron. */
  expectations: string[];
  quoted: boolean;
  handedOff: boolean;
};

export type CaseResult = {
  case: EvalCase;
  transcript: Transcript;
  checks: CodeChecks;
  verdict: Verdict | null;
  judgeError?: string;
  /** Criterios que fallaron (vacío si pasó). */
  failures: string[];
  passed: boolean;
  judgeCostMicros: number;
  simCostMicros: number;
};

export type CriterionKey =
  | "datos_inventados"
  | "sena"
  | "alternativa"
  | "politica"
  | "derivacion"
  | "tono"
  | "largo"
  | "sin_descuento";

export type CriterionScore = {
  key: CriterionKey;
  label: string;
  applicable: number;
  passed: number;
  /** Porcentaje de aprobados (o promedio para tono). */
  value: number;
  threshold: number;
  unit: "%" | "promedio";
  ok: boolean;
};
