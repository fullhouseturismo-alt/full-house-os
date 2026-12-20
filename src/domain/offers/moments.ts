// Momento de la estadía y tipo de viaje: definen qué ofertas tienen sentido ahora. Lógica pura.
import { differenceInCalendarDays, parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import type { Database } from "@/lib/supabase/database.types";

export type OfferWindow = Database["public"]["Enums"]["offer_window"];
export type OfferCategory = Database["public"]["Enums"]["offer_category"];

export const WINDOW_LABEL: Record<OfferWindow, string> = {
  booking: "Al reservar",
  pre_arrival_7d: "La semana antes de llegar",
  pre_arrival_72h: "Los 3 días antes de llegar",
  pre_arrival_24h: "El día antes de llegar",
  arrival_day: "El día que llega",
  first_evening: "La primera tarde",
  mid_stay: "Durante la estadía",
  pre_checkout: "Antes de irse",
  post_stay: "Después de irse",
};
/** Las que se pueden elegir en el catálogo: después de irse todavía no se ofrece nada. */
export const WINDOWS = (Object.keys(WINDOW_LABEL) as OfferWindow[]).filter(
  (w) => w !== "post_stay",
);

export const SEGMENT_LABEL = {
  familias: "Familias con chicos",
  parejas: "Parejas",
  amigos: "Grupos de amigos",
  solos: "Viajeros solos",
} as const;
export type Segment = keyof typeof SEGMENT_LABEL;
export const SEGMENTS = Object.keys(SEGMENT_LABEL) as Segment[];

export function segmentOf(p: { adults: number; children: number }): Segment {
  if (p.children > 0) return "familias";
  if (p.adults <= 1) return "solos";
  return p.adults === 2 ? "parejas" : "amigos";
}

/** Desde esta hora el día de llegada pasa a ser "la primera tarde". */
const EVENING = 17;

export type StayDates = {
  status: string;
  checkIn: string;
  checkOut: string;
  timezone: string;
};

/** En qué momento está la estadía. null: no es momento de ofrecer nada. */
export function windowAt(s: StayDates, now: Date): OfferWindow | null {
  const today = formatInTimeZone(now, s.timezone, "yyyy-MM-dd");
  const days = (a: string, b: string) =>
    differenceInCalendarDays(parseISO(a), parseISO(b));
  if (today > s.checkOut) return null;
  if (s.status === "confirmed") {
    const left = days(s.checkIn, today);
    if (left > 7) return "booking";
    if (left > 3) return "pre_arrival_7d";
    if (left > 1) return "pre_arrival_72h";
    return "pre_arrival_24h";
  }
  if (s.status !== "checked_in") return null;
  if (today <= s.checkIn)
    return Number(formatInTimeZone(now, s.timezone, "H")) >= EVENING
      ? "first_evening"
      : "arrival_day";
  return days(s.checkOut, today) <= 1 ? "pre_checkout" : "mid_stay";
}

/** Para qué día queda el pedido: define el cupo y cuándo hay que tenerlo listo. */
export function serviceDate(
  category: OfferCategory,
  s: { checkIn: string; checkOut: string },
  today: string,
): string {
  if (category === "late_checkout") return s.checkOut;
  if (category === "early_checkin" || today < s.checkIn) return s.checkIn;
  return today > s.checkOut ? s.checkOut : today;
}
