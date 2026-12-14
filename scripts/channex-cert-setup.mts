// Prepara en fhos-dev la propiedad de la certificación de Channex (docs.channex.io, PMS certification
// tests): "Test Property - Full House OS", en USD, con Twin Room y Double Room (2 personas) y los
// planes Best Available Rate (100) y Bed & Breakfast Rate (120) en cada uno.
// Carga 500 días de tarifas y restricciones con valores de hotel real (temporada, fines de semana)
// y algunas reservas para que la disponibilidad no sea pareja. Solo prepara datos: las pruebas se
// disparan desde la pantalla (Canales y Tarifas), como exige Channex. Es idempotente.
// Uso: npx dotenv -e .env.local -- tsx scripts/channex-cert-setup.mts
import { createReservation } from "@/domain/pms/inventory";
import { createServiceClient } from "@/lib/supabase/service";

const db = createServiceClient();
const ORG_SLUG = "channex-certificacion";
const NAME = "Test Property - Full House OS";
const TZ = "America/Argentina/Buenos_Aires";
const UNITS_PER_TYPE = 8;
const DAYS = 500;

function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new Error(`Falta ${what}`);
  return v;
}

function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

const today = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());

// Organización y propiedad (vinculada a la agencia Full House para verla en el panel).
let { data: org } = await db.from("organizations").select("id").eq("slug", ORG_SLUG).maybeSingle();
if (!org) {
  const r = await db
    .from("organizations")
    .insert({ kind: "client", name: "Certificación Channex", slug: ORG_SLUG, is_demo: true })
    .select("id")
    .single();
  if (r.error) throw r.error;
  org = r.data;
}
const orgId = org.id;
const { data: agency } = await db.from("organizations").select("id").eq("slug", "full-house").single();
if (agency)
  await db
    .from("agency_clients")
    .upsert({ agency_org_id: agency.id, client_org_id: orgId, access_level: "full" }, { onConflict: "agency_org_id,client_org_id", ignoreDuplicates: true });

let { data: prop } = await db
  .from("properties")
  .select("id")
  .eq("org_id", orgId)
  .eq("slug", ORG_SLUG)
  .maybeSingle();
if (!prop) {
  const r = await db
    .from("properties")
    .insert({
      org_id: orgId,
      name: NAME,
      slug: ORG_SLUG,
      type: "hotel",
      timezone: TZ,
      currency: "USD",
      city: "Córdoba",
      province: "Córdoba",
      country: "AR",
      is_demo: true,
    })
    .select("id")
    .single();
  if (r.error) throw r.error;
  prop = r.data;
}
const propertyId = prop.id;

// Tipos de habitación.
const typeIds: Record<string, string> = {};
for (const [i, name] of ["Twin Room", "Double Room"].entries()) {
  let { data: t } = await db
    .from("unit_types")
    .select("id")
    .eq("property_id", propertyId)
    .eq("name", name)
    .maybeSingle();
  if (!t) {
    const r = await db
      .from("unit_types")
      .insert({
        org_id: orgId,
        property_id: propertyId,
        name,
        max_adults: 2,
        max_children: 0,
        max_occupancy: 2,
        sort_order: i,
      })
      .select("id")
      .single();
    if (r.error) throw r.error;
    t = r.data;
  }
  typeIds[name] = t.id;
  const { count } = await db
    .from("units")
    .select("id", { count: "exact", head: true })
    .eq("unit_type_id", t.id);
  const missing = UNITS_PER_TYPE - (count ?? 0);
  if (missing > 0) {
    const prefix = name.startsWith("Twin") ? "T" : "D";
    const rows = Array.from({ length: missing }, (_, k) => ({
      org_id: orgId,
      property_id: propertyId,
      unit_type_id: t.id,
      name: `${prefix}${String((count ?? 0) + k + 1).padStart(2, "0")}`,
    }));
    const r = await db.from("units").insert(rows);
    if (r.error) throw r.error;
  }
}

// Planes de tarifa.
const planIds: Record<string, string> = {};
for (const [name, includes] of [
  ["Best Available Rate", "Solo alojamiento"],
  ["Bed & Breakfast Rate", "Desayuno incluido"],
] as const) {
  let { data: p } = await db
    .from("rate_plans")
    .select("id")
    .eq("property_id", propertyId)
    .eq("name", name)
    .maybeSingle();
  if (!p) {
    const r = await db
      .from("rate_plans")
      .insert({
        org_id: orgId,
        property_id: propertyId,
        name,
        includes,
        deposit_pct: 30,
        refundable: true,
        active: true,
      })
      .select("id")
      .single();
    if (r.error) throw r.error;
    p = r.data;
  }
  planIds[name] = p.id;
}

// Tarifas y restricciones de 500 días con forma de hotel real: base 100 (BAR) y 120 (B&B), más
// caro viernes y sábados, temporada alta en verano y julio, mínima de 2 noches los sábados de
// temporada alta.
function priceFor(date: string, base: number): number {
  const d = new Date(`${date}T00:00:00Z`);
  const wd = d.getUTCDay();
  const m = d.getUTCMonth() + 1;
  let p = base;
  if (wd === 5 || wd === 6) p += 15;
  if (m === 1 || m === 2 || m === 7) p = Math.round(p * 1.3);
  else if (m === 12 || m === 3) p = Math.round(p * 1.1);
  return p;
}
const rateRows = [];
const restrRows = [];
for (let i = 0; i < DAYS; i++) {
  const date = addDays(today, i);
  const d = new Date(`${date}T00:00:00Z`);
  const high = [1, 2, 7].includes(d.getUTCMonth() + 1);
  for (const [typeName, typeId] of Object.entries(typeIds)) {
    for (const [planName, planId] of Object.entries(planIds)) {
      const base = (planName.startsWith("Best") ? 100 : 120) + (typeName.startsWith("Double") ? 10 : 0);
      rateRows.push({
        org_id: orgId,
        property_id: propertyId,
        unit_type_id: typeId,
        rate_plan_id: planId,
        date,
        price_cents: priceFor(date, base) * 100,
        extra_adult_cents: 0,
        extra_child_cents: 0,
      });
      restrRows.push({
        org_id: orgId,
        property_id: propertyId,
        unit_type_id: typeId,
        rate_plan_id: planId,
        channel: null,
        date,
        min_nights: high && d.getUTCDay() === 6 ? 2 : 1,
        max_nights: null,
        closed: false,
        closed_to_arrival: false,
        closed_to_departure: false,
      });
    }
  }
}
for (let i = 0; i < rateRows.length; i += 1000) {
  const r = await db
    .from("rates")
    .upsert(rateRows.slice(i, i + 1000), { onConflict: "unit_type_id,rate_plan_id,date" });
  if (r.error) throw r.error;
}
for (let i = 0; i < restrRows.length; i += 1000) {
  const r = await db
    .from("restrictions")
    .upsert(restrRows.slice(i, i + 1000), {
      onConflict: "unit_type_id,rate_plan_id,channel,date",
    });
  if (r.error) throw r.error;
}

// Algunas reservas para que la disponibilidad tenga forma real (solo la primera vez).
const { count: resCount } = await db
  .from("reservations")
  .select("id", { count: "exact", head: true })
  .eq("property_id", propertyId);
if (!resCount) {
  let made = 0;
  for (let i = 3; i < 200; i += 4) {
    const typeName = i % 8 === 3 ? "Twin Room" : "Double Room";
    const nights = 1 + (i % 3);
    const r = await createReservation(
      db,
      {
        propertyId,
        unitTypeId: must(typeIds[typeName], typeName),
        checkIn: addDays(today, i),
        checkOut: addDays(today, i + nights),
        channel: "direct_phone",
        status: "confirmed",
        currency: "USD",
        totalCents: 100 * 100 * nights,
        isDemo: true,
      },
      { source: "system" },
    );
    if (r.ok) made++;
  }
  console.log(`Reservas de ejemplo: ${made}`);
}

// No hay que mandar nada todavía: lo encolado por las reservas lo limpia la primera sincronización.
await db.from("outbox").delete().eq("org_id", orgId).eq("kind", "channex_ari").eq("status", "pending");

console.log(`Propiedad: ${NAME} (${propertyId})`);
console.log(`Tipos: ${JSON.stringify(typeIds)}`);
console.log(`Planes: ${JSON.stringify(planIds)}`);
console.log(`Tarifas: ${rateRows.length} filas, restricciones: ${restrRows.length} filas`);
