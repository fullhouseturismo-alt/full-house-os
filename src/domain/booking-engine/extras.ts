// Extras de una reserva web: cuáles se cobran con la seña y cuáles se pagan en el hotel. La seña es el
// porcentaje del alojamiento más el 100% de los extras que se cobran con ella. Sin llamadas externas: lo usan el
// servidor y la página, así los dos dan el mismo número.
import { depositCents } from "@/domain/booking/stay";
import type { Database } from "@/lib/supabase/database.types";

type Category = Database["public"]["Enums"]["offer_category"];

/** Nada que comprar ni contratar antes: si la persona no viene, el hotel no perdió plata. */
const NO_PREPARATION: readonly Category[] = [
  "drinks",
  "late_checkout",
  "early_checkin",
  "upgrade",
];

/** Lo que eligió el hotel; si no eligió, los que requieren preparación van con la seña. */
export function chargedWithDeposit(o: {
  category: Category;
  payAtProperty: boolean | null;
}): boolean {
  return o.payAtProperty === null
    ? !NO_PREPARATION.includes(o.category)
    : !o.payAtProperty;
}

export type PricedExtra = {
  quantity: number;
  unitCents: number;
  withDeposit: boolean;
};

export function webTotals(
  lodgingCents: number,
  depositPct: number,
  extras: PricedExtra[],
): { totalCents: number; depositCents: number; balanceCents: number } {
  const sum = (list: PricedExtra[]) =>
    list.reduce((s, e) => s + e.quantity * e.unitCents, 0);
  const totalCents = lodgingCents + sum(extras);
  const deposit =
    depositCents(lodgingCents, depositPct) +
    sum(extras.filter((e) => e.withDeposit));
  return {
    totalCents,
    depositCents: deposit,
    balanceCents: totalCents - deposit,
  };
}
