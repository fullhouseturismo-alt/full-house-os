// Ritmo de envío y salud del dominio. Un dominio nuevo que manda mucho de golpe cae en spam: se arranca
// con 50 por día y se duplica cada día de envío. Si los rebotes o las quejas pasan el límite que pone
// Resend, la campaña se pausa sola.

export const FIRST_DAY = 50;
/** Tope diario de la cuenta de Resend: el plan gratis deja 100 (verificado el 16/12/2026). */
export function accountDailyLimit(): number {
  const v = Number(process.env.EMAIL_DAILY_LIMIT);
  return Number.isInteger(v) && v > 0 ? v : 100;
}

/** Cuántos pueden salir todavía hoy. */
export function remainingToday(
  u: { sentToday: number; sendDays: number; accountToday: number },
  accountLimit = accountDailyLimit(),
): number {
  const own = FIRST_DAY * 2 ** Math.min(u.sendDays, 12) - u.sentToday;
  return Math.max(0, Math.min(own, accountLimit - u.accountToday));
}

export const MAX_BOUNCE_RATE = 0.04;
export const MAX_COMPLAINT_RATE = 0.0008;

/** Motivo para pausar, o null. Con uno o dos casos sueltos no alcanza: puede ser azar. */
export function healthProblem(n: {
  sent: number;
  bounced: number;
  complained: number;
}): string | null {
  if (!n.sent) return null;
  if (n.complained >= 2 && n.complained / n.sent > MAX_COMPLAINT_RATE)
    return `${n.complained} personas la marcaron como spam`;
  if (n.bounced >= 3 && n.bounced / n.sent > MAX_BOUNCE_RATE)
    return `rebotaron ${n.bounced} de ${n.sent} emails`;
  return null;
}
