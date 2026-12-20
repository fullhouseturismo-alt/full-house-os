// Lo que falta cuando una reserva web ya pasó por el candado: cargar los extras elegidos en la
// cuenta, dejar el pedido y la tarea para el equipo y anotar que se vendieron. Se puede correr dos
// veces sin duplicar.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { track } from "@/domain/events/track";
import { addCharge } from "@/domain/pms/folio";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

const Extras = z.array(
  z.object({
    offer_id: z.uuid(),
    name: z.string(),
    quantity: z.number().int().min(1),
    unit_price_cents: z.number().int().min(1),
    /** Entró en la seña. Las reservas anteriores al 15/12/2026 no lo tienen: se pagaban en el hotel. */
    with_deposit: z.boolean().default(false),
    impression_id: z.uuid().nullish(),
  }),
);
export const readExtras = (v: unknown) => Extras.safeParse(v).data ?? [];
export const extrasTotal = (v: unknown) =>
  readExtras(v).reduce((s, e) => s + e.quantity * e.unit_price_cents, 0);

/** Lo que se pagó de extras junto con la seña. */
export const prepaidExtras = (v: unknown) =>
  extrasTotal(readExtras(v).filter((e) => e.with_deposit));

export async function bookExtras(
  db: Db,
  q: {
    id: string;
    org_id: string;
    property_id: string;
    guest_id: string | null;
    currency: string;
    extras: unknown;
  },
  reservationId: string,
  checkIn: string,
  guestName: string | null,
): Promise<void> {
  const extras = readExtras(q.extras);
  if (!extras.length) return;
  for (const e of extras) {
    const r = await addCharge(db, {
      reservationId,
      kind: "extra",
      description: e.name,
      quantity: e.quantity,
      unitPriceCents: e.unit_price_cents,
      ref: `web:${q.id}:${e.offer_id}`,
      date: checkIn,
    });
    if (!r.ok) throw new Error(`extra de la web: ${r.error}`);
  }
  const ref = `web-extras:${q.id}`;
  const { count } = await db
    .from("tasks")
    .select("id", { count: "exact", head: true })
    .eq("property_id", q.property_id)
    .eq("source_ref", ref);
  if (count) return;
  const currency = q.currency === "USD" ? "USD" : "ARS";
  const total = extrasTotal(extras);
  const now = new Date().toISOString();
  const { data: order, error } = await db
    .from("orders")
    .insert({
      org_id: q.org_id,
      property_id: q.property_id,
      reservation_id: reservationId,
      guest_id: q.guest_id,
      items: extras.map((e) => ({
        ...e,
        impression_id: e.impression_id ?? null,
      })),
      total_cents: total,
      currency,
      status: "requested",
      payment: "folio",
      service_date: checkIn,
    })
    .select("id")
    .single();
  if (error) throw new Error(`pedido de la web: ${error.message}`);
  for (const e of extras)
    if (e.impression_id)
      await db
        .from("offer_impressions")
        .update({
          accepted: true,
          accepted_at: now,
          reservation_id: reservationId,
          revenue_cents: e.quantity * e.unit_price_cents,
        })
        .eq("id", e.impression_id)
        .eq("org_id", q.org_id);
  const shared = {
    orgId: q.org_id,
    propertyId: q.property_id,
    guestId: q.guest_id,
    source: "system" as const,
    channel: "web",
    currency,
  } as const;
  await track(db, [
    {
      ...shared,
      name: "order_placed",
      dedupKey: `order_placed:${order.id}`,
      valueCents: total,
      properties: {
        order_id: order.id,
        reservation_id: reservationId,
        quote_id: q.id,
      },
    },
    ...extras.map((e) => ({
      ...shared,
      name: "offer_accepted" as const,
      dedupKey: `offer_accepted:${q.id}:${e.offer_id}`,
      valueCents: e.quantity * e.unit_price_cents,
      properties: { offer_id: e.offer_id, reservation_id: reservationId },
    })),
  ]);
  // La tarea va al final: es la marca de que todo lo anterior quedó hecho.
  const { error: taskError } = await db.from("tasks").insert({
    org_id: q.org_id,
    property_id: q.property_id,
    reservation_id: reservationId,
    type: "request",
    title:
      `Preparar para ${guestName ?? "el huésped"}: ${extras.map((e) => `${e.quantity} x ${e.name}`).join(", ")}`.slice(
        0,
        200,
      ),
    details: `Lo eligió al reservar por la web. Ya está cargado en su cuenta. ${extras
      .map(
        (e) =>
          `${e.name}: ${e.with_deposit ? "ya está pago, se cobró con la seña" : "se paga en el hotel"}`,
      )
      .join(". ")}.`,
    due_at: `${checkIn}T15:00:00Z`,
    origin: "system",
    source_ref: ref,
  });
  if (taskError) throw new Error(`tarea de extras: ${taskError.message}`);
}
