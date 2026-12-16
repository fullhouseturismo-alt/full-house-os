// Huéspedes y campañas de prueba para Email, en un alojamiento descartable.
import type { Db } from "./supabase";
import type { WebHotel } from "./web-hotel";

/** Huésped que ya se alojó. Estadía vieja y sin unidad asignada: no ocupa inventario. */
export async function seedStay(
  db: Db,
  h: WebHotel,
  o: { n: number; consent?: boolean; children?: number; month?: number },
): Promise<string> {
  const { data: g } = await db
    .from("guests")
    .insert({
      org_id: h.orgId,
      first_name: `Pareja${o.n}`,
      last_name: "Prueba",
      display_name: `Pareja${o.n} Prueba`,
      email: `pareja${o.n}-${h.run}@example.com`,
      is_demo: true,
    })
    .select("id")
    .single()
    .throwOnError();
  const month = String(o.month ?? 1).padStart(2, "0");
  await db
    .from("reservations")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      guest_id: g!.id,
      unit_type_id: h.typeId,
      check_in: `2025-${month}-10`,
      check_out: `2025-${month}-12`,
      adults: 2,
      children: o.children ?? 0,
      status: "checked_out",
      channel: "direct_web",
      total_cents: 100_000_00,
      currency: "ARS",
      is_demo: true,
    })
    .throwOnError();
  if (o.consent !== false)
    await db
      .from("consents")
      .insert({
        org_id: h.orgId,
        guest_id: g!.id,
        kind: "marketing_email",
        granted: true,
        source: "test",
      })
      .throwOnError();
  return g!.id;
}

/** Campaña ya enviada (simulada) a una persona, con un segmento que los incluye a todos. */
export async function seedCampaign(db: Db, h: WebHotel, guestId: string) {
  const P = { org_id: h.orgId, property_id: h.propertyId };
  const { data: s } = await db
    .from("segments")
    .insert({ ...P, name: "Todos", definition: { reglas: [] } })
    .select("id")
    .single()
    .throwOnError();
  const { data: c } = await db
    .from("email_campaigns")
    .insert({
      ...P,
      name: "Anterior",
      subject: "Anterior",
      segment_id: s!.id,
      status: "sent",
      sent_at: "2026-11-01T15:00:00Z",
      audience_size: 1,
      content: { blocks: [{ type: "text", text: "Hola {{nombre}}" }] },
    })
    .select("id")
    .single()
    .throwOnError();
  const { data: e } = await db
    .from("email_sends")
    .insert({
      ...P,
      campaign_id: c!.id,
      guest_id: guestId,
      recipient_key: guestId,
      status: "simulated",
      sent_at: "2026-11-01T15:00:00Z",
    })
    .select("id")
    .single()
    .throwOnError();
  return { campaignId: c!.id, sendId: e!.id };
}
