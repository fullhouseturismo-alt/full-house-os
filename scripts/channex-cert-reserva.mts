// Prueba 11 de la certificación de Channex: hace de OTA (Booking CRS en staging) sobre la propiedad
// "Test Property - Full House OS". Crea una reserva, la cambia y la cancela, y después de cada paso
// espera a que Full House OS la levante sola (la tarea channex-bookings lee el feed cada 2 minutos y
// confirma cada revisión con ack). No toca nuestra base: solo mira cómo quedó la reserva.
// Uso: npx dotenv -e .env.local -- tsx scripts/channex-cert-reserva.mts [crear|cambiar|cancelar] [id]
// Nunca imprime la clave. Siempre fuerza staging.
import { channexApi } from "@/integrations/channex";
import { createServiceClient } from "@/lib/supabase/service";

process.env.CHANNEX_MODE = "test";

const PROPERTY = "dc921022-2d8e-4585-bc7a-083a859de3b1";
const db = createServiceClient();
const { client } = channexApi();

async function externalId(localKind: string, localId: string, unitTypeId?: string) {
  let q = db
    .from("channel_mappings")
    .select("external_id")
    .eq("property_id", PROPERTY)
    .eq("local_kind", localKind)
    .eq("local_id", localId);
  if (unitTypeId) q = q.eq("unit_type_id", unitTypeId);
  const { data } = await q.single();
  if (!data) throw new Error(`Falta el mapeo de ${localKind}`);
  return data.external_id;
}

const { data: conn } = await db
  .from("channel_connections")
  .select("external_property_id")
  .eq("property_id", PROPERTY)
  .eq("provider", "channex")
  .single();
const channexProperty = conn?.external_property_id;
if (!channexProperty) throw new Error("La propiedad de test no está conectada con Channex");

const TWIN = "aa6a9d34-de13-44cb-968d-2ec9d2fd9ac4";
const BAR = "a1f58630-1abe-4e1b-8d70-90ff49d2f9f5";
const roomType = await externalId("unit_type", TWIN);
const ratePlan = await externalId("rate_plan", BAR, TWIN);

function booking(arrival: string, nights: number, price: string, status?: string) {
  const days: Record<string, string> = {};
  const d = new Date(`${arrival}T00:00:00Z`);
  for (let i = 0; i < nights; i++) {
    days[d.toISOString().slice(0, 10)] = price;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  const departure = d.toISOString().slice(0, 10);
  return {
    ...(status ? { status } : {}),
    property_id: channexProperty,
    ota_reservation_code: process.env.CERT_CODE ?? "FHOS-CERT-11",
    ota_name: "Booking.com",
    arrival_date: arrival,
    departure_date: departure,
    currency: "USD",
    ota_commission: "15.00",
    customer: {
      name: "Prueba",
      surname: "Certificacion",
      mail: "prueba.certificacion@example.com",
      country: "AR",
      city: "Córdoba",
      phone: "+5493510000000",
    },
    rooms: [
      {
        room_type_id: roomType,
        rate_plan_id: ratePlan,
        days,
        occupancy: { adults: 2, children: 0, infants: 0 },
      },
    ],
  };
}

const [step, id] = process.argv.slice(2);
if (step === "crear") {
  await client.installApplication(channexProperty, "booking_crs");
  const b = await client.createCrsBooking(booking("2027-12-05", 2, "120.00"));
  console.log("Creada en Channex:", b.id, "revisión", b.revisionId);
} else if (step === "cambiar" && id) {
  const b = await client.updateCrsBooking(id, booking("2027-12-06", 3, "125.00", "modified"));
  console.log("Cambiada en Channex:", b.status, "revisión", b.revisionId);
} else if (step === "cancelar" && id) {
  const b = await client.updateCrsBooking(id, booking("2027-12-06", 3, "125.00", "cancelled"));
  console.log("Cancelada en Channex:", b.status, "revisión", b.revisionId);
} else {
  console.log("Uso: channex-cert-reserva.mts crear | cambiar <id> | cancelar <id>");
}
