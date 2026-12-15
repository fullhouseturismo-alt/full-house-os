// Hotel descartable con su web de reservas publicada: una cabaña, tarifa, dos extras y seña del 30%.
// Se borra entero al final: las pruebas no tocan la demo.
import { addDays } from "@/domain/booking/stay";
import { loadWebProperty } from "@/domain/booking-engine/property";
import { startWebBooking } from "@/domain/booking-engine/start";
import { toLocalDateString } from "@/lib/dates";
import { runId, type Db } from "./supabase";

export type WebHotel = {
  run: string;
  name: string;
  slug: string;
  orgId: string;
  propertyId: string;
  typeId: string;
  planId: string;
  offers: { breakfast: string; barbecue: string; wine: string };
  today: string;
  /** Fecha a `n` días de hoy. */
  day: (n: number) => string;
};

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

export const NIGHT_CENTS = 100_000_00;

export async function createWebHotel(db: Db): Promise<WebHotel> {
  await sweepWebHotels(db);
  const run = runId();
  const name = `Cabañas Web ${run}`;
  const slug = `e2e-web-${run}`;
  const today = toLocalDateString(new Date());
  const day = (n: number) => addDays(today, n);
  const org = await must(
    db
      .from("organizations")
      .insert({ kind: "client", name, slug, is_demo: true })
      .select("id")
      .single(),
  );
  const agency = await must(
    db.from("organizations").select("id").eq("slug", "full-house").single(),
  );
  await must(
    db
      .from("agency_clients")
      .insert({ agency_org_id: agency.id, client_org_id: org.id })
      .select(),
  );
  const prop = await must(
    db
      .from("properties")
      .insert({
        org_id: org.id,
        name,
        slug,
        city: "Villa General Belgrano",
        province: "Córdoba",
        is_demo: true,
        settings: {
          booking_engine: {
            enabled: true,
            color: "#1f4d3a",
            benefit: "desayuno para dos",
            whatsapp: "+5493515550000",
            translations: {
              "Cabaña Arroyo": { en: "Arroyo Cabin", pt: "Cabana Arroyo" },
              "desayuno para dos": {
                en: "breakfast for two",
                pt: "café da manhã para dois",
              },
            },
          },
        },
      })
      .select("id")
      .single(),
  );
  const base = { org_id: org.id, property_id: prop.id };
  const type = await must(
    db
      .from("unit_types")
      .insert({
        ...base,
        name: "Cabaña Arroyo",
        description: "Para dos, con deck sobre el arroyo.",
        max_adults: 2,
        max_children: 1,
        max_occupancy: 3,
        amenities: ["wifi", "parrilla"],
      })
      .select("id")
      .single(),
  );
  await must(
    db
      .from("units")
      .insert({ ...base, unit_type_id: type.id, name: "Arroyo 1" })
      .select("id"),
  );
  const plan = await must(
    db
      .from("rate_plans")
      .insert({
        ...base,
        name: "Tarifa estándar",
        deposit_pct: 30,
        cancellation_policy: { texto: "Sin cargo hasta 15 días antes." },
      })
      .select("id")
      .single(),
  );
  await must(
    db
      .from("rates")
      .insert(
        Array.from({ length: 90 }, (_, i) => ({
          ...base,
          unit_type_id: type.id,
          rate_plan_id: plan.id,
          date: day(i),
          price_cents: NIGHT_CENTS,
        })),
      )
      .select("id"),
  );
  const offers = await must(
    db
      .from("offers")
      .insert([
        {
          ...base,
          name: "Desayuno serrano",
          category: "food" as const,
          price_cents: 14_000_00,
          windows: ["pre_arrival_72h" as const],
        },
        {
          ...base,
          name: "Kit de asado",
          category: "food" as const,
          price_cents: 45_000_00,
          windows: ["pre_arrival_7d" as const],
        },
        {
          ...base,
          name: "Vino de bienvenida",
          category: "drinks" as const,
          price_cents: 20_000_00,
          windows: ["booking" as const],
        },
      ])
      .select("id, name"),
  );
  const offer = (n: string) => offers.find((o) => o.name === n)!.id;
  return {
    run,
    name,
    slug,
    orgId: org.id,
    propertyId: prop.id,
    typeId: type.id,
    planId: plan.id,
    offers: {
      breakfast: offer("Desayuno serrano"),
      barbecue: offer("Kit de asado"),
      wine: offer("Vino de bienvenida"),
    },
    today,
    day,
  };
}

export async function deleteWebHotel(db: Db, h: WebHotel | undefined) {
  if (!h) return;
  // Si la página todavía está guardando algo, el borrado puede chocar: se insiste.
  for (let left = 3; ; left--) {
    const { error } = await db.from("organizations").delete().eq("id", h.orgId);
    if (!error) return;
    if (left === 0) throw error;
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

/** Borra los hoteles descartables que dejó una corrida cortada (más de 2 horas). */
async function sweepWebHotels(db: Db) {
  await db
    .from("organizations")
    .delete()
    .eq("is_demo", true)
    .like("slug", "e2e-web-%")
    .lt("created_at", new Date(Date.now() - 2 * 3_600_000).toISOString());
}

/** Una reserva empezada y sin pagar, para mirar la página del pago. */
export async function createWebQuote(db: Db, h: WebHotel, from = 10) {
  const r = await startWebBooking(db, {
    property: (await loadWebProperty(db, h.slug))!,
    lang: "es",
    stay: {
      checkIn: h.day(from),
      checkOut: h.day(from + 2),
      adults: 2,
      children: 0,
      childrenAges: [],
    },
    unitTypeId: h.typeId,
    ratePlanId: h.planId,
    extras: [],
    guest: {
      firstName: "Ana",
      lastName: "Prueba",
      email: `ana-${h.run}@example.com`,
      phone: "+5493515551234",
    },
    consents: { email: false, whatsapp: false },
    attribution: {},
  });
  if (!r.ok) throw new Error(r.error);
  return r.quoteId;
}

/** Como si hubieran pasado los 15 minutos para pagar. */
export async function expireHold(db: Db, quoteId: string) {
  const rows = await must(
    db
      .from("inventory_blocks")
      .update({ expires_at: new Date(Date.now() - 60_000).toISOString() })
      .eq("quote_id", quoteId)
      .select("id"),
  );
  if (rows.length !== 1) throw new Error("no había fecha guardada");
}
