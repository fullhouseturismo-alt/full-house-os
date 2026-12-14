// Prueba real contra Channex STAGING con el alojamiento demo (Complejo Sierras Demo).
// 1) Aprovisiona en staging la propiedad, tipos y planes (idempotente) y guarda los mapeos en fhos-dev.
// 2) Manda disponibilidad, tarifas y restricciones de los próximos 30 días por el mismo camino que
//    usa la app (pushAri) y las lee de vuelta de la API para compararlas.
// 3) Con --reserva: intenta crear una reserva de prueba por Booking CRS (necesita la aplicación
//    instalada en la propiedad) y la procesa por el feed, igual que la tarea programada.
// Uso: npx dotenv -e .env.local -- tsx scripts/channex-staging.mts [--reserva]
// Nunca imprime la clave. Siempre fuerza staging.
import { addDays } from "@/domain/channels/channex-ari";
import { provisionChannexProperty } from "@/domain/channels/channex-provision";
import { pushAri, todayIn } from "@/domain/channels/channex-push";
import { channexApi } from "@/integrations/channex";
import { channexNotices } from "@/integrations/channex/notices";
import { pullBookingFeed } from "@/integrations/channex/webhook";
import { createServiceClient } from "@/lib/supabase/service";

// El modo se lee al pedir el cliente: se fuerza staging antes.
process.env.CHANNEX_MODE = "test";

const PROPERTY = "8d770639-c449-4580-a2a1-b9a0ea9a0021";
const db = createServiceClient();
const { client, mode } = channexApi();
console.log(`Modo: ${mode} (staging)`);

const prov = await provisionChannexProperty(db, client, PROPERTY);
console.log("Propiedad en Channex:", prov.externalPropertyId, prov.propertyCreated ? "(creada)" : "(ya estaba)");
for (const r of prov.roomTypes) console.log("  tipo", r.unitTypeId, "->", r.externalId, r.created ? "(creado)" : "");
for (const r of prov.ratePlans)
  console.log("  plan", r.ratePlanId, "x tipo", r.unitTypeId, "->", r.externalId, r.created ? "(creado)" : "");

const today = todayIn("America/Argentina/Buenos_Aires");
const to = addDays(today, 29);
const push = await pushAri(db, client, {
  propertyId: PROPERTY,
  segments: [{ scope: "all", unitTypeIds: null, ratePlanIds: null, from: today, to, dates: null }],
  kind: "push_delta",
});
console.log("Envío de 30 días:", JSON.stringify(push).slice(0, 600));

// Channex aplica en segundo plano: se espera un poco antes de leer.
await new Promise((r) => setTimeout(r, 8000));
const { data: avail } = await db.rpc("availability", {
  p_property_id: PROPERTY,
  p_check_in: today,
  p_check_out: addDays(to, 1),
});
const remoteAvail = await client.readAvailability(prov.externalPropertyId, today, to);
let diffs = 0;
for (const r of prov.roomTypes) {
  for (const a of (avail ?? []).filter((x) => x.unit_type_id === r.unitTypeId)) {
    const remote = remoteAvail[r.externalId]?.[a.night];
    if (remote !== a.available) {
      diffs++;
      if (diffs <= 5) console.log(`  diferencia ${a.night} tipo ${r.unitTypeId}: nuestra ${a.available}, Channex ${remote}`);
    }
  }
}
console.log(`Disponibilidad leída de Channex: ${diffs === 0 ? "coincide en los 30 días" : `${diffs} diferencias`}`);

const remoteRes = await client.readRestrictions(prov.externalPropertyId, today, to);
const first = prov.ratePlans[0];
const sample = remoteRes[first.externalId] ?? {};
const days = Object.keys(sample).sort().slice(0, 3);
console.log("Muestra de tarifas y restricciones en Channex (primer plan):");
for (const d of days) console.log(" ", d, JSON.stringify(sample[d]));
const { data: ourRate } = await db
  .from("rates")
  .select("date, price_cents")
  .eq("unit_type_id", first.unitTypeId)
  .eq("rate_plan_id", first.ratePlanId)
  .in("date", days);
console.log("Nuestras tarifas (centavos):", JSON.stringify(ourRate));

if (process.argv.includes("--reserva")) {
  const checkIn = addDays(today, 45);
  const rt = prov.roomTypes[0];
  const rp = prov.ratePlans.find((p) => p.unitTypeId === rt.unitTypeId)!;
  try {
    await client.installApplication(prov.externalPropertyId, "booking_crs");
    const b = await client.createCrsBooking({
      property_id: prov.externalPropertyId,
      ota_reservation_code: `FHOS-${Date.now().toString(36)}`,
      ota_name: "Booking.com",
      arrival_date: checkIn,
      departure_date: addDays(checkIn, 2),
      currency: "ARS",
      ota_commission: "15000.00",
      customer: {
        name: "Prueba",
        surname: "Staging",
        mail: "prueba.staging@example.com",
        country: "AR",
        city: "Córdoba",
        phone: "+5493510000000",
      },
      rooms: [
        {
          room_type_id: rt.externalId,
          rate_plan_id: rp.externalId,
          days: { [checkIn]: "50000.00", [addDays(checkIn, 1)]: "50000.00" },
          occupancy: { adults: 2, children: 0, infants: 0 },
        },
      ],
    });
    console.log("Reserva de prueba creada en Channex:", b.id, "revisión", b.revisionId);
    await new Promise((r) => setTimeout(r, 5000));
    const pull = await pullBookingFeed(db, { port: client, notices: channexNotices(db) }, prov.externalPropertyId);
    console.log("Feed procesado:", JSON.stringify(pull));
    const { data: res } = await db
      .from("reservations")
      .select("id, status, channel, check_in, check_out, total_cents, ota_commission_pct, channex_booking_id")
      .like("channex_booking_id", `${b.id}%`);
    console.log("Reserva en Full House OS:", JSON.stringify(res));
  } catch (err) {
    console.log(
      "No se pudo crear la reserva de prueba por API:",
      err instanceof Error ? err.message : String(err),
    );
    console.log("Probablemente falta instalar la aplicación Booking CRS en la propiedad de staging.");
  }
}
