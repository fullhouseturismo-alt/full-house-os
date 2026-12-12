// Cuentas del calendario (rack): qué días se ven, dónde cae cada barra y a qué fechas queda una
// reserva cuando se la suelta en otro día. Fechas como texto YYYY-MM-DD, sin zonas horarias.

const DAY = 86_400_000;

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY)
    .toISOString()
    .slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY,
  );
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/** Lunes de la semana de esa fecha. */
export function startOfWeek(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 domingo
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}

export function dayRange(start: string, count: number): string[] {
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}

/** 0 domingo ... 6 sábado. */
export function weekday(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export type BarLayout = {
  /** Columna del primer día visible de la barra (0 = primer día del rango). */
  start: number;
  /** Cantidad de días que ocupa dentro del rango. */
  span: number;
  /** La barra empieza antes del rango visible. */
  cutStart: boolean;
  /** La barra sigue después del rango visible. */
  cutEnd: boolean;
};

/**
 * Ubica una estadía [checkIn, checkOut) en el rango visible de `days` días desde `rangeStart`.
 * Devuelve null si no se ve ninguna noche.
 */
export function barLayout(
  checkIn: string,
  checkOut: string,
  rangeStart: string,
  days: number,
): BarLayout | null {
  const rangeEnd = addDays(rangeStart, days);
  if (checkOut <= rangeStart || checkIn >= rangeEnd) return null;
  const from = checkIn < rangeStart ? rangeStart : checkIn;
  const to = checkOut > rangeEnd ? rangeEnd : checkOut;
  return {
    start: diffDays(rangeStart, from),
    span: diffDays(from, to),
    cutStart: checkIn < rangeStart,
    cutEnd: checkOut > rangeEnd,
  };
}

/**
 * Nuevas fechas al soltar una barra: `grabOffset` es en qué noche de la estadía se agarró
 * (0 = la primera) y `dropDate` el día donde se soltó. Se mantiene la cantidad de noches.
 */
export function datesAfterDrop(
  checkIn: string,
  checkOut: string,
  grabOffset: number,
  dropDate: string,
): { checkIn: string; checkOut: string } {
  const nights = diffDays(checkIn, checkOut);
  const offset = Math.min(Math.max(0, grabOffset), Math.max(0, nights - 1));
  const newIn = addDays(dropDate, -offset);
  return { checkIn: newIn, checkOut: addDays(newIn, nights) };
}

/** Normaliza los parámetros de la URL del calendario. */
export function calendarWindow(
  desde: string | undefined,
  dias: string | undefined,
  today: string,
): { start: string; days: number } {
  const allowed = [7, 14, 21, 28];
  const n = Number(dias);
  const days = allowed.includes(n) ? n : 21;
  const start = desde && isIsoDate(desde) ? desde : addDays(today, -2);
  return { start, days };
}
