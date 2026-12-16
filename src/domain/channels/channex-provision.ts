// Aprovisionamiento de un alojamiento en Channex: crea lo que falte (propiedad, un tipo de
// habitación por tipo de unidad y un plan de tarifa por cada plan nuestro y tipo) y guarda la
// conexión y los mapeos. Idempotente: si se corta a la mitad o se corre dos veces, reusa lo que
// ya existe en Channex (por id guardado o por nombre) y no duplica nada.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { UUID_RE, type ChannexPort } from "./channex-port";
import { strictReads } from "@/lib/supabase/strict-reads";

type Db = SupabaseClient<Database>;

export type ProvisionSummary = {
  connectionId: string;
  externalPropertyId: string;
  propertyCreated: boolean;
  roomTypes: { unitTypeId: string; externalId: string; created: boolean }[];
  ratePlans: {
    ratePlanId: string;
    unitTypeId: string;
    externalId: string;
    created: boolean;
  }[];
};

/** Nombre de la propiedad en Channex. */
export function channexTitle(name: string): string {
  return `${name} (Full House OS)`;
}

/** Ocupación por defecto: 2 adultos o el máximo si es menor. */
function defaultOccupancy(maxAdults: number): number {
  return Math.max(1, Math.min(2, maxAdults));
}

async function upsertMapping(
  db: Db,
  row: {
    org_id: string;
    property_id: string;
    connection_id: string;
    local_kind: "unit_type" | "rate_plan";
    local_id: string;
    unit_type_id: string | null;
    external_id: string;
    meta?: Json;
  },
) {
  // Si otro local ya tenía ese id externo, se libera primero (un id de Channex, un solo mapeo).
  await db
    .from("channel_mappings")
    .delete()
    .eq("connection_id", row.connection_id)
    .eq("local_kind", row.local_kind)
    .eq("external_id", row.external_id)
    .neq("local_id", row.local_id);
  const q = db
    .from("channel_mappings")
    .select("id")
    .eq("connection_id", row.connection_id)
    .eq("local_kind", row.local_kind)
    .eq("local_id", row.local_id);
  const { data: existing } = await (
    row.unit_type_id
      ? q.eq("unit_type_id", row.unit_type_id)
      : q.is("unit_type_id", null)
  ).maybeSingle();
  if (existing) {
    const { error } = await db
      .from("channel_mappings")
      .update({ external_id: row.external_id, meta: row.meta ?? {} })
      .eq("id", existing.id);
    if (error) throw error;
  } else {
    const { error } = await db
      .from("channel_mappings")
      .insert({ ...row, meta: row.meta ?? {} });
    if (error) throw error;
  }
}

/**
 * Tipo de propiedad para Channex (define cómo cobra: los tipos de hotel pagan por propiedad, los de
 * alquiler temporario por unidad). Complejos de cabañas van como lodge, que factura como hotel.
 */
export function channexPropertyType(
  type: Database["public"]["Enums"]["property_type"] | null,
): string {
  switch (type) {
    case "apart_hotel":
      return "apart_hotel";
    case "hostel":
      return "hostel";
    case "cabins":
      return "lodge";
    default:
      return "hotel";
  }
}

export async function provisionChannexProperty(
  raw: Db,
  port: ChannexPort,
  propertyId: string,
): Promise<ProvisionSummary> {
  const db = strictReads(raw);
  const { data: prop, error } = await db
    .from("properties")
    .select("id, org_id, name, currency, timezone, country, city, type")
    .eq("id", propertyId)
    .single();
  if (error || !prop) throw new Error("No encontré el alojamiento");

  // 1. Conexión
  let { data: conn } = await db
    .from("channel_connections")
    .select("id, external_property_id, status")
    .eq("property_id", propertyId)
    .eq("provider", "channex")
    .maybeSingle();
  if (!conn) {
    const { data, error: e } = await db
      .from("channel_connections")
      .insert({
        org_id: prop.org_id,
        property_id: propertyId,
        provider: "channex",
        status: "pending",
      })
      .select("id, external_property_id, status")
      .single();
    if (e || !data) throw e ?? new Error("No se creó la conexión");
    conn = data;
  }

  // 2. Propiedad en Channex: la guardada, o una con el mismo nombre, o una nueva.
  const title = channexTitle(prop.name);
  let externalPropertyId: string | null = null;
  let propertyCreated = false;
  if (conn.external_property_id && UUID_RE.test(conn.external_property_id)) {
    try {
      externalPropertyId = (await port.getProperty(conn.external_property_id))
        .id;
    } catch (err) {
      if ((err as { status?: number }).status !== 404) throw err;
    }
  }
  if (!externalPropertyId) {
    const found = (await port.listProperties()).find(
      (p) => p.attributes.title === title,
    );
    if (found) externalPropertyId = found.id;
  }
  if (!externalPropertyId) {
    externalPropertyId = (
      await port.createProperty({
        title,
        currency: prop.currency,
        timezone: prop.timezone,
        propertyType: channexPropertyType(prop.type),
        country: prop.country,
        city: prop.city,
      })
    ).id;
    propertyCreated = true;
  }
  if (conn.external_property_id !== externalPropertyId) {
    await db
      .from("channel_connections")
      .update({ external_property_id: externalPropertyId })
      .eq("id", conn.id);
    // Mapeos de otra propiedad (o de demostración) ya no sirven.
    await db.from("channel_mappings").delete().eq("connection_id", conn.id);
  }

  const { data: mappings } = await db
    .from("channel_mappings")
    .select("local_kind, local_id, unit_type_id, external_id")
    .eq("connection_id", conn.id);
  const savedType = new Map<string, string>();
  const savedPlan = new Map<string, string>();
  for (const m of mappings ?? []) {
    if (m.local_kind === "unit_type") savedType.set(m.local_id, m.external_id);
    else if (m.unit_type_id)
      savedPlan.set(`${m.local_id}|${m.unit_type_id}`, m.external_id);
  }

  // 3. Tipos de habitación
  const [{ data: unitTypes }, { data: units }, { data: ratePlans }] =
    await Promise.all([
      db
        .from("unit_types")
        .select("id, name, max_adults, max_children, sort_order")
        .eq("property_id", propertyId)
        .order("sort_order")
        .order("name"),
      db
        .from("units")
        .select("unit_type_id")
        .eq("property_id", propertyId)
        .eq("active", true),
      db
        .from("rate_plans")
        .select("id, name")
        .eq("property_id", propertyId)
        .eq("active", true)
        .order("created_at"),
    ]);
  const unitCount = new Map<string, number>();
  for (const u of units ?? [])
    unitCount.set(u.unit_type_id, (unitCount.get(u.unit_type_id) ?? 0) + 1);

  const remoteTypes = await port.listRoomTypes(externalPropertyId);
  const summary: ProvisionSummary = {
    connectionId: conn.id,
    externalPropertyId,
    propertyCreated,
    roomTypes: [],
    ratePlans: [],
  };
  for (const t of unitTypes ?? []) {
    const count = Math.max(1, unitCount.get(t.id) ?? 0);
    const saved = savedType.get(t.id);
    let remote =
      remoteTypes.find((r) => r.id === saved) ??
      remoteTypes.find((r) => r.attributes.title === t.name);
    let created = false;
    if (!remote) {
      remote = await port.createRoomType({
        propertyId: externalPropertyId,
        title: t.name,
        countOfRooms: count,
        occAdults: t.max_adults,
        occChildren: t.max_children,
        defaultOccupancy: defaultOccupancy(t.max_adults),
      });
      created = true;
    } else if (remote.attributes.count_of_rooms !== count) {
      await port.updateRoomTypeCount(remote.id, count);
    }
    await upsertMapping(db, {
      org_id: prop.org_id,
      property_id: propertyId,
      connection_id: conn.id,
      local_kind: "unit_type",
      local_id: t.id,
      unit_type_id: null,
      external_id: remote.id,
    });
    summary.roomTypes.push({
      unitTypeId: t.id,
      externalId: remote.id,
      created,
    });
  }

  // 4. Planes de tarifa: uno por plan nuestro y tipo de habitación.
  const remotePlans = await port.listRatePlans(externalPropertyId);
  for (const t of unitTypes ?? []) {
    const roomTypeId = summary.roomTypes.find(
      (r) => r.unitTypeId === t.id,
    )!.externalId;
    for (const rp of ratePlans ?? []) {
      const saved = savedPlan.get(`${rp.id}|${t.id}`);
      let remote =
        remotePlans.find((p) => p.id === saved) ??
        remotePlans.find(
          (p) =>
            p.attributes.title === rp.name &&
            p.relationships?.room_type?.data.id === roomTypeId,
        );
      let created = false;
      if (!remote) {
        remote = await port.createRatePlan({
          propertyId: externalPropertyId,
          roomTypeId,
          title: rp.name,
          currency: prop.currency,
          maxAdults: t.max_adults,
          defaultOccupancy: defaultOccupancy(t.max_adults),
        });
        created = true;
      }
      const options = remote.attributes.options ?? [];
      const sellMode =
        remote.attributes.sell_mode ?? (created ? "per_person" : "per_room");
      const occupancies =
        options.length > 0
          ? options.map((o) => o.occupancy).sort((a, b) => a - b)
          : Array.from({ length: t.max_adults }, (_, i) => i + 1);
      await upsertMapping(db, {
        org_id: prop.org_id,
        property_id: propertyId,
        connection_id: conn.id,
        local_kind: "rate_plan",
        local_id: rp.id,
        unit_type_id: t.id,
        external_id: remote.id,
        meta: { sell_mode: sellMode, occupancies } as Json,
      });
      summary.ratePlans.push({
        ratePlanId: rp.id,
        unitTypeId: t.id,
        externalId: remote.id,
        created,
      });
    }
  }

  await db
    .from("channel_connections")
    .update({
      status: "active",
      connected_at:
        conn.status === "active" ? undefined : new Date().toISOString(),
      last_error: null,
    })
    .eq("id", conn.id);
  return summary;
}

/**
 * Webhook de reservas de la propiedad hacia nuestra API (si no existe ya). El secreto va como
 * encabezado propio; Channex lo manda en cada aviso.
 */
export async function ensureBookingWebhook(
  port: ChannexPort,
  externalPropertyId: string,
  callbackUrl: string,
  secret: string | null,
): Promise<{ id: string; created: boolean }> {
  const list = await port.listWebhooks();
  const found = list.find(
    (w) =>
      w.attributes.callback_url === callbackUrl &&
      (w.attributes.property_id === externalPropertyId ||
        w.attributes.property_id === undefined),
  );
  if (found) return { id: found.id, created: false };
  const w = await port.createWebhook({
    propertyId: externalPropertyId,
    callbackUrl,
    secretHeader: secret,
  });
  return { id: w.id, created: true };
}
