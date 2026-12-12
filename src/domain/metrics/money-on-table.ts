// "Plata en la mesa" (docs/METRICAS.md, Comercial): cotizaciones vencidas sin seña en el período,
// con monto por moneda, motivo y cuántas se recuperaron después de un seguimiento. Lógica pura:
// recibe filas ya leídas y devuelve los números con su etiqueta de confianza.
// Definiciones:
// - Vencida sin seña: no está pagada y su validez pasó (status expired, o enviada con valid_until
//   vencido aunque la tarea todavía no la haya marcado). Cuenta por fecha de vencimiento
//   (expired_at, o valid_until si falta).
// - Una sola por oportunidad: si la oportunidad tuvo varias cotizaciones vencidas, cuenta la última;
//   si alguna de sus cotizaciones se pagó, la oportunidad no deja plata en la mesa.
// - Recuperada por seguimiento: seña pagada en el período después de al menos un seguimiento
//   enviado de esa misma cotización. Es secuencia en el tiempo, no prueba de causa: PROXY.
import type { Database } from "@/lib/supabase/database.types";

export type Confidence = Database["public"]["Enums"]["confidence"];
export type Currency = "ARS" | "USD";

export type QuoteFact = {
  id: string;
  opportunityId: string | null;
  conversationId: string | null;
  guestName: string | null;
  status: string;
  totalCents: number;
  currency: Currency;
  createdAt: string;
  validUntil: string | null;
  expiredAt: string | null;
  paidAt: string | null;
  lostReason: string | null;
  objections: readonly string[];
  /** Último mensaje del huésped en la conversación (cualquier fecha). */
  lastInboundAt: string | null;
  isDemo: boolean;
};

export type FollowupFact = {
  quoteId: string;
  status: string;
  sentAt: string | null;
};

export type MoneyByCurrency = { currency: Currency; cents: number }[];

export type TableRow = {
  quoteId: string;
  conversationId: string | null;
  guestName: string;
  totalCents: number;
  currency: Currency;
  expiredOn: string;
  reason: string;
  reasonKind: "lost_reason" | "objection" | "no_reply" | "unknown";
  followupsSent: number;
};

export type MoneyOnTableReport = {
  onTable: { count: number; totals: MoneyByCurrency; confidence: Confidence };
  reasons: { reason: string; count: number; totals: MoneyByCurrency }[];
  reasonsConfidence: Confidence;
  recovered: { count: number; totals: MoneyByCurrency; confidence: Confidence };
  /** Vencidas que tuvieron al menos un seguimiento enviado. */
  withFollowup: { count: number; of: number; confidence: Confidence };
  rows: TableRow[];
  hasDemo: boolean;
};

export const NO_REPLY = "Sin respuesta";
export const NO_REASON = "Sin motivo registrado";

function addMoney(
  acc: Map<Currency, number>,
  currency: Currency,
  cents: number,
) {
  acc.set(currency, (acc.get(currency) ?? 0) + cents);
}

function toList(acc: Map<Currency, number>): MoneyByCurrency {
  return [...acc.entries()]
    .map(([currency, cents]) => ({ currency, cents }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

const ms = (iso: string) => Date.parse(iso);

export function isExpiredUnpaid(q: QuoteFact, now: Date): boolean {
  if (q.status === "paid" || q.paidAt) return false;
  if (q.status === "expired") return true;
  return q.validUntil !== null && ms(q.validUntil) <= now.getTime();
}

export function expiryOf(q: QuoteFact): string | null {
  return q.expiredAt ?? q.validUntil;
}

/** Motivo: el de la oportunidad perdida, si no la última objeción, si no si contestó o no. */
export function reasonFor(
  q: QuoteFact,
): Pick<TableRow, "reason" | "reasonKind"> {
  if (q.lostReason?.trim())
    return { reason: q.lostReason.trim(), reasonKind: "lost_reason" };
  const last = q.objections.at(-1)?.trim();
  if (last) return { reason: last, reasonKind: "objection" };
  if (!q.lastInboundAt || ms(q.lastInboundAt) <= ms(q.createdAt))
    return { reason: NO_REPLY, reasonKind: "no_reply" };
  return { reason: NO_REASON, reasonKind: "unknown" };
}

export function moneyOnTable(
  quotes: readonly QuoteFact[],
  followups: readonly FollowupFact[],
  period: { from: Date; to: Date },
  now: Date = new Date(),
  /** Pagos de prueba (Mercado Pago simulado): lo recuperado baja a HIPÓTESIS. */
  opts: { paymentsSimulated?: boolean } = {},
): MoneyOnTableReport {
  const from = period.from.getTime();
  const to = period.to.getTime();
  const sentByQuote = new Map<string, number[]>();
  for (const f of followups)
    if (f.status === "sent" && f.sentAt)
      sentByQuote.set(f.quoteId, [
        ...(sentByQuote.get(f.quoteId) ?? []),
        ms(f.sentAt),
      ]);

  const paidOpportunities = new Set(
    quotes
      .filter((q) => q.opportunityId && (q.paidAt || q.status === "paid"))
      .map((q) => q.opportunityId),
  );

  // Vencidas en el período, una por oportunidad (la última cotización).
  const latest = new Map<string, QuoteFact>();
  for (const q of quotes) {
    if (!isExpiredUnpaid(q, now)) continue;
    const exp = expiryOf(q);
    if (!exp || ms(exp) < from || ms(exp) > to) continue;
    if (q.opportunityId && paidOpportunities.has(q.opportunityId)) continue;
    const key = q.opportunityId ?? `q:${q.id}`;
    const prev = latest.get(key);
    if (!prev || ms(q.createdAt) > ms(prev.createdAt)) latest.set(key, q);
  }
  const expired = [...latest.values()].sort(
    (a, b) => ms(expiryOf(b) ?? b.createdAt) - ms(expiryOf(a) ?? a.createdAt),
  );

  const totals = new Map<Currency, number>();
  const byReason = new Map<
    string,
    { count: number; totals: Map<Currency, number> }
  >();
  let withFollowup = 0;
  const rows: TableRow[] = expired.map((q) => {
    addMoney(totals, q.currency, q.totalCents);
    const r = reasonFor(q);
    const bucket = byReason.get(r.reason) ?? { count: 0, totals: new Map() };
    bucket.count++;
    addMoney(bucket.totals, q.currency, q.totalCents);
    byReason.set(r.reason, bucket);
    const sent = sentByQuote.get(q.id)?.length ?? 0;
    if (sent > 0) withFollowup++;
    return {
      quoteId: q.id,
      conversationId: q.conversationId,
      guestName: q.guestName ?? "Sin nombre",
      totalCents: q.totalCents,
      currency: q.currency,
      expiredOn: expiryOf(q) ?? q.createdAt,
      ...r,
      followupsSent: sent,
    };
  });

  const recoveredTotals = new Map<Currency, number>();
  let recovered = 0;
  for (const q of quotes) {
    if (!q.paidAt) continue;
    const paid = ms(q.paidAt);
    if (paid < from || paid > to) continue;
    if (!(sentByQuote.get(q.id) ?? []).some((s) => s < paid)) continue;
    recovered++;
    addMoney(recoveredTotals, q.currency, q.totalCents);
  }

  return {
    // Monto y vencimiento salen de la cotización guardada y de la falta de pago registrada.
    onTable: {
      count: rows.length,
      totals: toList(totals),
      confidence: "verified",
    },
    reasons: [...byReason.entries()]
      .map(([reason, b]) => ({
        reason,
        count: b.count,
        totals: toList(b.totals),
      }))
      .sort((a, b) => b.count - a.count),
    // El motivo lo anota el bot o una persona a partir de la charla: inferido.
    reasonsConfidence: "proxy",
    recovered: {
      count: recovered,
      totals: toList(recoveredTotals),
      confidence: opts.paymentsSimulated ? "hypothesis" : "proxy",
    },
    withFollowup: {
      count: withFollowup,
      of: rows.length,
      confidence: "verified",
    },
    rows,
    hasDemo: quotes.some((q) => q.isDemo),
  };
}
