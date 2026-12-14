// Mapeo con el channel manager: arma la lista de tipos de unidad y planes de tarifa del
// alojamiento con su id del otro lado (si lo tienen) y cuenta qué falta. En Channex cada plan de
// tarifa pertenece a un tipo de habitación, así que un plan se mapea una vez por tipo de unidad.
// Puro.

export type LocalKind = "unit_type" | "rate_plan";

export type MappingRow = {
  /** Clave estable para la pantalla: el id del tipo, o plan-tipo. */
  key: string;
  kind: LocalKind;
  localId: string;
  /** Tipo de unidad al que pertenece el plan (null en filas de tipo de unidad). */
  unitTypeId: string | null;
  name: string;
  /** Tipo de unidad del plan, para mostrar "en Cabaña 4". */
  typeName: string | null;
  externalId: string | null;
  mapped: boolean;
};

export type MappingSummary = {
  rows: MappingRow[];
  total: number;
  mapped: number;
  missing: number;
  complete: boolean;
};

export const LOCAL_KIND_LABEL: Record<LocalKind, string> = {
  unit_type: "Tipo de unidad",
  rate_plan: "Plan de tarifa",
};

/** Cruza lo local con los mapeos guardados: cada tipo de unidad seguido de sus planes. */
export function buildMappingRows(input: {
  unitTypes: { id: string; name: string }[];
  ratePlans: { id: string; name: string }[];
  mappings: {
    local_kind: string;
    local_id: string;
    unit_type_id?: string | null;
    external_id: string;
  }[];
}): MappingSummary {
  const byKey = new Map<string, string>();
  for (const m of input.mappings) {
    const ext = m.external_id.trim();
    if (!ext) continue;
    if (m.local_kind === "unit_type") byKey.set(m.local_id, ext);
    else if (m.local_kind === "rate_plan" && m.unit_type_id)
      byKey.set(`${m.local_id}-${m.unit_type_id}`, ext);
  }
  const rows: MappingRow[] = [];
  for (const t of input.unitTypes) {
    const ext = byKey.get(t.id) ?? null;
    rows.push({
      key: t.id,
      kind: "unit_type",
      localId: t.id,
      unitTypeId: null,
      name: t.name,
      typeName: null,
      externalId: ext,
      mapped: ext !== null,
    });
    for (const p of input.ratePlans) {
      const key = `${p.id}-${t.id}`;
      const pext = byKey.get(key) ?? null;
      rows.push({
        key,
        kind: "rate_plan",
        localId: p.id,
        unitTypeId: t.id,
        name: p.name,
        typeName: t.name,
        externalId: pext,
        mapped: pext !== null,
      });
    }
  }
  const mapped = rows.filter((r) => r.mapped).length;
  return {
    rows,
    total: rows.length,
    mapped,
    missing: rows.length - mapped,
    complete: rows.length > 0 && mapped === rows.length,
  };
}
