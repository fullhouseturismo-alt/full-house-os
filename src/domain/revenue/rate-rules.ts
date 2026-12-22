// Sugerencias de tarifa con reglas que se pueden explicar: cuántas unidades quedan, cuántos días faltan,
// cómo viene la venta contra el año anterior, fines de semana largos y eventos del hotel. Solo sugiere
// subir. Si una fecha viene floja no se toca el precio: de eso se ocupan las cinco palancas
// (src/domain/contact/gaps.ts). Nada se aplica sin que una persona lo apruebe.
import { addDays, nightsBetween } from "@/domain/booking/stay";
import { isWeekendNight } from "@/domain/contact/gaps";
import type { SpecialDate } from "./holidays";

export type DayFacts = {
  unitTypeId: string;
  day: string;
  units: number;
  free: number;
  sold: number;
  /** Noches vendidas a esta misma altura para la misma fecha del año anterior. */
  lastYear: number;
  priceCents: number | null;
  currency: "ARS" | "USD";
};

export type Reason = {
  kind: "scarcity" | "pace" | "long_weekend" | "event";
  text: string;
  pct: number;
};

export type Suggestion = {
  unitTypeId: string;
  from: string;
  to: string;
  pct: number;
  reasons: Reason[];
  /** Precio más bajo y más alto por noche, antes del cambio. */
  priceFromCents: number;
  priceToCents: number;
  currency: "ARS" | "USD";
};

/** Muy cerca de la fecha ya no se toca: el que está por reservar vio otro precio. */
export const MIN_LEAD_DAYS = 7;
export const MAX_RAISE_PCT = 25;
/** Con menos reservas que estas el año anterior, comparar es azar. */
const MIN_LAST_YEAR = 3;

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

function reasonsFor(
  d: DayFacts,
  lead: number,
  pace: { now: number; before: number } | null,
  specials: readonly SpecialDate[],
): Reason[] {
  if (d.units === 0 || d.free === 0 || !d.priceCents) return [];
  const occupancy = (d.units - d.free) / d.units;
  const out: Reason[] = [];
  // Pocas unidades y todavía falta: cuanto más falta, más margen hay para subir. Un tipo con una o dos
  // unidades queda "casi lleno" con una reserva, por eso ahí pide que falte más.
  const enough = d.units >= 3 ? 14 : 30;
  if (occupancy >= 0.7 && lead >= enough)
    out.push({
      kind: "scarcity",
      pct: lead >= 30 ? 10 : 7,
      text: `${d.free === 1 ? "Queda 1 unidad" : `Quedan ${d.free} unidades`} de ${d.units} y faltan ${lead} días.`,
    });
  if (pace && pace.before >= MIN_LAST_YEAR && pace.now >= pace.before * 1.2)
    out.push({
      kind: "pace",
      pct: 5,
      text: `Esa semana ya tenés ${plural(pace.now, "noche vendida", "noches vendidas")}; el año pasado, a esta altura, eran ${pace.before}.`,
    });
  const special = specials.find((s) => s.from <= d.day && d.day <= s.to);
  // Un feriado solo no alcanza: tiene que haber ya algo vendido que muestre que la fecha se mueve.
  if (special && occupancy >= 0.4)
    out.push({
      kind: special.kind,
      pct: special.kind === "event" ? 10 : 8,
      text: `${special.name}: ya está vendido el ${Math.round(occupancy * 100)}%.`,
    });
  return out;
}

const same = (a: Reason[], b: Reason[]) =>
  a.length === b.length && a.every((r, i) => r.kind === b[i]!.kind);

/** Junta noches seguidas con los mismos motivos en una sola sugerencia. */
export function suggestRates(
  facts: readonly DayFacts[],
  today: string,
  specials: readonly SpecialDate[],
): Suggestion[] {
  const byType = new Map<string, DayFacts[]>();
  for (const f of facts)
    byType.set(f.unitTypeId, [...(byType.get(f.unitTypeId) ?? []), f]);
  const out: Suggestion[] = [];
  for (const [unitTypeId, list] of byType) {
    const days = [...list].sort((a, b) => a.day.localeCompare(b.day));
    const week = (day: string) =>
      days.filter((x) => x.day >= addDays(day, -3) && x.day <= addDays(day, 3));
    let open: (Suggestion & { last: Reason[] }) | null = null;
    for (const d of days) {
      const lead = nightsBetween(today, d.day);
      const near = week(d.day);
      const reasons =
        lead < MIN_LEAD_DAYS
          ? []
          : reasonsFor(
              d,
              lead,
              {
                now: near.reduce((n, x) => n + x.sold, 0),
                before: near.reduce((n, x) => n + x.lastYear, 0),
              },
              specials,
            );
      if (!reasons.length) {
        open = null;
        continue;
      }
      const price = d.priceCents!;
      if (
        open &&
        addDays(open.to, 1) === d.day &&
        same(open.last, reasons) &&
        open.currency === d.currency
      ) {
        open.to = d.day;
        open.priceFromCents = Math.min(open.priceFromCents, price);
        open.priceToCents = Math.max(open.priceToCents, price);
        continue;
      }
      open = {
        unitTypeId,
        from: d.day,
        to: d.day,
        pct: Math.min(
          MAX_RAISE_PCT,
          reasons.reduce((n, r) => n + r.pct, 0),
        ),
        reasons,
        last: reasons,
        priceFromCents: price,
        priceToCents: price,
        currency: d.currency,
      };
      out.push(open);
    }
  }
  return out
    .map((s) => ({
      unitTypeId: s.unitTypeId,
      from: s.from,
      to: s.to,
      pct: s.pct,
      reasons: s.reasons,
      priceFromCents: s.priceFromCents,
      priceToCents: s.priceToCents,
      currency: s.currency,
    }))
    .sort((a, b) => a.from.localeCompare(b.from) || b.pct - a.pct);
}

/** "3 noches, con fin de semana" para mostrar el tramo. */
export function nightsText(from: string, to: string): string {
  const n = nightsBetween(from, to) + 1;
  let weekend = false;
  for (let i = 0; i < n; i++)
    if (isWeekendNight(addDays(from, i))) weekend = true;
  return `${plural(n, "noche", "noches")}${weekend ? ", con fin de semana" : ""}`;
}
