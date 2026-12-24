// Fechas: se guardan en UTC (timestamptz) y se muestran en hora de Argentina
// (o en la zona del alojamiento cuando se pasa).
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { es } from "date-fns/locale";

export const AR_TZ = "America/Argentina/Buenos_Aires";

/** "11/12/2026" */
export function formatDate(date: Date | string, tz: string = AR_TZ): string {
  return formatInTimeZone(new Date(date), tz, "dd/MM/yyyy", { locale: es });
}

/** "11/12/2026 14:30" */
export function formatDateTime(date: Date | string, tz: string = AR_TZ): string {
  return formatInTimeZone(new Date(date), tz, "dd/MM/yyyy HH:mm", { locale: es });
}

/** "viernes 11 de diciembre" */
export function formatLongDate(date: Date | string, tz: string = AR_TZ): string {
  return formatInTimeZone(new Date(date), tz, "EEEE d 'de' MMMM", { locale: es });
}

/** Fecha calendario (YYYY-MM-DD) de un instante en la zona dada. */
export function toLocalDateString(date: Date | string, tz: string = AR_TZ): string {
  return formatInTimeZone(new Date(date), tz, "yyyy-MM-dd");
}

/** Convierte una fecha y hora locales ("2026-12-11", "14:30") al instante UTC. */
export function localToUtc(
  localDate: string,
  localTime = "00:00",
  tz: string = AR_TZ,
): Date {
  return fromZonedTime(`${localDate}T${localTime}:00`, tz);
}

/** Hora local, de 0 a 23. */
export function localHour(date: Date, tz: string = AR_TZ): number {
  return Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      hour: "2-digit",
      hourCycle: "h23",
    }).format(date),
  );
}
