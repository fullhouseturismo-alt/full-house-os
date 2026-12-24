// Grupos que no entran en una sola unidad: la combinación más chica de unidades libres donde
// entran todos, con las personas ya repartidas (al menos un adulto en cada una). Lógica pura.
import {
  evaluateStay,
  type StayContext,
  type StayData,
  type StayRequest,
  type UnitTypeInfo,
} from "./stay";

export type CombinedUnit = {
  unitTypeId: string;
  name: string;
  adults: number;
  childrenAges: number[];
};

const MAX_UNITS = 4;

/** Reparte a las personas, o null si no entran. */
export function distribute(
  units: UnitTypeInfo[],
  adults: number,
  ages: number[],
): CombinedUnit[] | null {
  if (adults < units.length) return null;
  const out = units.map((u) => ({
    unitTypeId: u.id,
    name: u.name,
    adults: 1,
    childrenAges: [] as number[],
  }));
  const room = (i: number) =>
    units[i]!.maxOccupancy - out[i]!.adults - out[i]!.childrenAges.length;
  if (units.some((_, i) => room(i) < 0)) return null;
  // Primero los chicos, que tienen el cupo más justo; después los adultos que faltan.
  for (const age of ages) {
    const i = units
      .map((u, k) => ({
        k,
        free: Math.min(room(k), u.maxChildren - out[k]!.childrenAges.length),
      }))
      .sort((a, b) => b.free - a.free)[0]!;
    if (i.free < 1) return null;
    out[i.k]!.childrenAges.push(age);
  }
  for (let left = adults - units.length; left > 0; left--) {
    const i = units
      .map((u, k) => ({
        k,
        free: Math.min(room(k), u.maxAdults - out[k]!.adults),
      }))
      .sort((a, b) => b.free - a.free)[0]!;
    if (i.free < 1) return null;
    out[i.k]!.adults++;
  }
  return out;
}

/** Combinación con menos unidades y menos lugares sobrantes, verificada para esas noches. */
export function combineUnits(
  data: StayData,
  req: StayRequest,
  ctx: StayContext = {},
): CombinedUnit[] | null {
  const ages = Array.from(
    { length: req.children },
    (_, i) => req.childrenAges?.[i] ?? 10,
  );
  // La capacidad se mira al repartir: acá solo importa si está libre y se puede vender.
  const free = evaluateStay(
    data,
    { ...req, adults: 1, children: 0, childrenAges: [] },
    ctx,
  )
    .filter((o) => o.ok && o.verified)
    .map((o) => ({
      info: data.unitTypes.find((t) => t.id === o.unitTypeId)!,
      free: o.unitsFree,
    }));
  let best: { units: CombinedUnit[]; spare: number } | null = null;
  const pick = (from: number, chosen: UnitTypeInfo[], size: number) => {
    if (chosen.length === size) {
      const units = distribute(chosen, req.adults, ages);
      const spare =
        chosen.reduce((s, u) => s + u.maxOccupancy, 0) -
        req.adults -
        req.children;
      if (units && (!best || spare < best.spare)) best = { units, spare };
      return;
    }
    for (let i = from; i < free.length; i++) {
      const used = chosen.filter((c) => c.id === free[i]!.info.id).length;
      if (used < free[i]!.free) pick(i, [...chosen, free[i]!.info], size);
    }
  };
  for (let size = 2; size <= MAX_UNITS && !best; size++) pick(0, [], size);
  return (best as { units: CombinedUnit[] } | null)?.units ?? null;
}
