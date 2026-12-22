// Números de los paneles (docs/METRICAS.md): valida lo que devuelve la base y calcula ocupación, ADR,
// RevPAR, TRevPAR, ahorro en comisiones y lo que deja cada canal, cada uno con su etiqueta de confianza.
import { z } from "zod";
import { addDays, nightsBetween } from "@/domain/booking/stay";
import { lowest, type Labeled } from "@/domain/metrics/ads";

const confidence = z.enum(["verified", "proxy", "hypothesis"]);
const n = z.coerce.number();
const nullable = z
  .union([z.number(), z.string()])
  .nullable()
  .transform((v) => (v === null ? null : Number(v)));
const currency = z.string().transform((c) => (c === "USD" ? "USD" : "ARS"));

export const PanelData = z.object({
  currency,
  stay: z.object({
    available: n,
    sold: n,
    sold_in_currency: n,
    room: n,
    extras: n,
    ad_spend: n,
    direct: n,
    ota: n,
  }),
  channels: z.array(
    z.object({
      channel: z.string(),
      currency,
      reservations: n,
      nights: n,
      total: n,
      commission: n,
      fee: n,
      net: n,
      confidence,
    }),
  ),
  avoided: z.object({ cents: n, reservations: n, confidence }),
  funnel: z.object({
    inquiries: n,
    stages: z.object({ qualified: n, quoted: n, deposits: n }),
    on_table: z.object({ quotes: n, cents: n }),
  }),
  assistant: z.object({ count: n, deposits: n, total: n, confidence }),
  response: z.object({ answered: n, total: n, median: nullable }),
  response_bands: z.array(z.object({ band: z.string(), n, median: nullable })),
  extras: z.array(
    z.object({ segment: z.string(), stays: n, with_extras: n, cents: n }),
  ),
});
export type PanelData = z.infer<typeof PanelData>;

const Cash = z.object({
  currency,
  deposits_held_cents: n,
  due_30d_cents: n,
  due_60d_cents: n,
  due_90d_cents: n,
  deposits_30d_cents: n,
  deposits_60d_cents: n,
  deposits_90d_cents: n,
});
export type Cash = z.infer<typeof Cash>;

export const OutlookData = z.object({
  months: z.array(
    z.object({
      month: z.string(),
      nights_available: n,
      nights_sold: n,
      occupancy: nullable,
      room_revenue_cents: n,
      extras_revenue_cents: n,
      ad_spend_cents: n,
      commission_cents: n,
      payment_fee_cents: n,
      adr_cents: nullable,
      revpar_cents: nullable,
      trevpar_cents: nullable,
      fixed_cents: nullable,
      variable_cents: nullable,
      costs_complete: z.boolean(),
      margin_per_night_cents: nullable,
      break_even_occupancy: nullable,
      break_even_confidence: confidence,
    }),
  ),
  cash: Cash.nullable(),
  other_cash: z.array(Cash),
  pace: z.array(
    z.object({ month: z.string(), nights: n, last_year: n, confidence }),
  ),
  pickup: z.object({ reservations: n, nights: n, total: n }),
});
export type OutlookData = z.infer<typeof OutlookData>;
export type MonthRow = OutlookData["months"][number];

const ratio = (a: number, b: number) => (b > 0 ? a / b : null);
const per = (a: number, b: number) => (b > 0 ? Math.round(a / b) : null);

export type Kpis = {
  occupancy: number | null;
  nights: number;
  adrCents: number | null;
  revparCents: number | null;
  trevparCents: number | null;
  revenueCents: number;
  directShare: number | null;
  avoided: Labeled;
  commission: Labeled;
  quoteRate: number | null;
  depositRate: number | null;
  extrasShare: number | null;
  extrasPerStayCents: number | null;
};

export function kpisOf(d: PanelData): Kpis {
  const s = d.stay;
  const own = d.channels.filter((c) => c.currency === d.currency);
  const paid = own.filter((c) => c.commission > 0);
  const stays = d.extras.reduce((t, e) => t + e.stays, 0);
  return {
    occupancy: ratio(s.sold, s.available),
    nights: s.sold,
    adrCents: per(s.room, s.sold_in_currency),
    revparCents: per(s.room, s.available),
    trevparCents: per(s.room + s.extras, s.available),
    revenueCents: s.room + s.extras,
    directShare: ratio(
      d.channels
        .filter((c) => c.channel.startsWith("direct_"))
        .reduce((t, c) => t + c.reservations, 0),
      d.channels.reduce((t, c) => t + c.reservations, 0),
    ),
    avoided: { value: d.avoided.cents, confidence: d.avoided.confidence },
    commission: {
      value: own.reduce((t, c) => t + c.commission, 0),
      confidence: lowest(paid.map((c) => c.confidence)),
    },
    quoteRate: ratio(d.funnel.stages.quoted, d.funnel.stages.qualified),
    depositRate: ratio(d.funnel.stages.deposits, d.funnel.stages.quoted),
    extrasShare: ratio(
      d.extras.reduce((t, e) => t + e.with_extras, 0),
      stays,
    ),
    extrasPerStayCents: per(
      d.extras.reduce((t, e) => t + e.cents, 0),
      stays,
    ),
  };
}

/** Caja de los próximos días: lo que falta cobrar y las señas ya cobradas de esas mismas estadías. */
export function cashWindows(c: Cash | null) {
  return ([30, 60, 90] as const).map((days) => ({
    days,
    dueCents: c ? c[`due_${days}d_cents`] : 0,
    heldCents: c ? c[`deposits_${days}d_cents`] : 0,
  }));
}

export type Month = { key: string; from: string; to: string };

/** Mes "AAAA-MM" pedido, o el actual si no es válido. */
export function monthOf(asked: string, today: string): Month {
  const key = /^20\d{2}-(0[1-9]|1[0-2])$/.test(asked)
    ? asked
    : today.slice(0, 7);
  const from = `${key}-01`;
  return { key, from, to: addDays(shiftMonth(key, 1) + "-01", -1) };
}

export function shiftMonth(key: string, by: number): string {
  const [y, m] = key.split("-").map(Number) as [number, number];
  const t = y * 12 + (m - 1) + by;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}

/** Los mismos días, justo antes. */
export function previousPeriod(from: string, to: string) {
  const days = nightsBetween(from, to) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

const MONTHS =
  "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(
    " ",
  );
export const monthName = (key: string) =>
  `${MONTHS[Number(key.slice(5, 7)) - 1]} de ${key.slice(0, 4)}`;
export const monthShort = (key: string) =>
  MONTHS[Number(key.slice(5, 7)) - 1]!.slice(0, 3);

/** "45 segundos", "3 min", "2 h 10 min". */
export function waitText(seconds: number | null): string {
  if (seconds === null) return "Sin dato";
  if (seconds < 60) return `${Math.round(seconds)} segundos`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  if (h >= 48) return `${Math.round(h / 24)} días`;
  return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}
