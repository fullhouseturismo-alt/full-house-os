// Puntaje de lead de 0 a 100: qué tan cerca está una consulta de pagar la seña. Lo calculan
// reglas fijas por código (fechas, personas, cotización, link de pago, rapidez de respuesta,
// objeciones, sentimiento) más un ajuste chico del modelo, acotado a ±10. Cada regla deja su
// motivo para mostrar por qué la consulta tiene ese puntaje. Lógica pura.

export type LeadSignals = {
  hasDates: boolean;
  hasPeople: boolean;
  childrenAgesKnown: boolean;
  hasOccasion: boolean;
  quoteSent: boolean;
  paymentLinkSent: boolean;
  /** Mediana de minutos que tarda el huésped en contestar al hotel. null si no hay datos. */
  guestReplyMedianMinutes: number | null;
  guestMessages: number;
  objections: string[];
  sentiment: number | null;
  /** Días desde el último mensaje del huésped. */
  daysSinceLastInbound: number | null;
  stage: string;
  intent: string | null;
};

export type ScoreReason = { code: string; label: string; points: number };

export type LeadScore = { score: number; reasons: ScoreReason[] };

export const MODEL_ADJUSTMENT_LIMIT = 10;

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

export function leadScore(
  s: LeadSignals,
  modelAdjustment = 0,
  modelReason: string | null = null,
): LeadScore {
  if (s.stage === "confirmed")
    return {
      score: 100,
      reasons: [{ code: "won", label: "Reserva confirmada", points: 100 }],
    };
  if (s.stage === "lost")
    return {
      score: 0,
      reasons: [{ code: "lost", label: "Consulta perdida", points: 0 }],
    };

  const reasons: ScoreReason[] = [
    { code: "base", label: "Consulta abierta", points: 10 },
  ];
  const add = (code: string, label: string, points: number) =>
    reasons.push({ code, label, points });

  if (s.hasDates) add("dates", "Fechas concretas", 20);
  if (s.hasPeople) add("people", "Cantidad de personas", 15);
  if (s.childrenAgesKnown) add("children_ages", "Edades de los chicos", 3);
  if (s.hasOccasion) add("occasion", "Contó el motivo del viaje", 5);
  if (s.quoteSent) add("quote_sent", "Cotización enviada", 15);
  if (s.paymentLinkSent) add("payment_link", "Link de seña enviado", 10);
  if (s.stage === "deposit_pending")
    add("deposit_pending", "Seña en curso", 10);
  if (s.guestReplyMedianMinutes !== null) {
    if (s.guestReplyMedianMinutes <= 15)
      add("fast_reply", "Contesta rápido", 10);
    else if (s.guestReplyMedianMinutes <= 120)
      add("ok_reply", "Contesta en el día", 5);
  }
  if (s.guestMessages >= 4) add("engaged", "Charla activa", 5);
  if (s.intent === "booking") add("intent_booking", "Quiere reservar", 5);
  if (s.intent === "complaint") add("intent_complaint", "Reclamo", -10);

  const objections = new Set(s.objections);
  if (objections.has("precio"))
    add("objection_price", "Objeción de precio", -10);
  const others = [...objections].filter((o) => o !== "precio").length;
  if (others) add("objections", "Otras objeciones", -Math.min(10, others * 5));

  if (s.sentiment !== null && s.sentiment < 0)
    add("negative", "Tono negativo", s.sentiment * 5);
  if (s.sentiment !== null && s.sentiment > 0)
    add("positive", "Tono positivo", 3);

  if (s.daysSinceLastInbound !== null) {
    if (s.daysSinceLastInbound >= 7)
      add("stale", "Hace una semana que no escribe", -20);
    else if (s.daysSinceLastInbound >= 3)
      add("cooling", "Hace días que no escribe", -10);
  }

  const adj = Math.round(
    clamp(modelAdjustment, -MODEL_ADJUSTMENT_LIMIT, MODEL_ADJUSTMENT_LIMIT),
  );
  if (adj !== 0)
    add(
      "model",
      modelReason?.trim().slice(0, 120) || "Ajuste por la lectura de la charla",
      adj,
    );

  const total = reasons.reduce((sum, r) => sum + r.points, 0);
  return { score: clamp(Math.round(total), 0, 100), reasons };
}

/** Mediana de minutos entre un mensaje del hotel y la siguiente respuesta del huésped. */
export function guestReplyMedianMinutes(
  messages: { direction: string; sent_at: string }[],
): number | null {
  const gaps: number[] = [];
  let lastOut: number | null = null;
  for (const m of messages) {
    const t = new Date(m.sent_at).getTime();
    if (m.direction === "out") lastOut ??= t;
    else if (m.direction === "in" && lastOut !== null) {
      gaps.push((t - lastOut) / 60_000);
      lastOut = null;
    }
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median =
    gaps.length % 2 ? gaps[mid]! : (gaps[mid - 1]! + gaps[mid]!) / 2;
  return Math.max(0, Math.round(median));
}
