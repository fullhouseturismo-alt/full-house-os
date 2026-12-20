// Ofertas contra la base: qué se puede pedir, una destacada por vez, cupo sin sobreventa, pedido sin
// duplicar que suma a la cuenta, pago de Mercado Pago, anulación y aislamiento entre hoteles.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  eligibleOffers,
  nextOffers,
  recordShown,
  type OfferStay,
} from "@/domain/offers/next";
import { placeOrder } from "@/domain/offers/order";
import { loadWebOffers } from "@/domain/booking-engine/search";
import { savePulse } from "@/domain/concierge/pulse";
import { orderPaymentLink, payOrder } from "@/integrations/order-payment";
import { runJourneys } from "@/integrations/journeys";
import { localToUtc } from "@/lib/dates";
import { seedInHouse, type TestStay } from "../helpers/stay";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";

vi.mock("server-only", () => ({}));
const db = adminClient();
let h: WebHotel;
let other: WebHotel;
let owner: TestUser;
let stranger: TestUser;
const TZ = "America/Argentina/Buenos_Aires";

const stayOf = (s: TestStay, o: Partial<OfferStay> = {}): OfferStay => ({
  orgId: h.orgId,
  propertyId: h.propertyId,
  reservationId: s.reservationId,
  guestId: s.guestId,
  unitId: s.unitId,
  status: "checked_in",
  checkIn: h.day(-1),
  checkOut: h.day(3),
  timezone: TZ,
  adults: 2,
  children: 0,
  currency: "ARS",
  today: h.today,
  ...o,
});
async function offer(o: {
  name: string;
  price?: number;
  cost?: number;
  cap?: number;
  segments?: string[];
  category?: "food" | "late_checkout";
  windows?: ("mid_stay" | "pre_checkout" | "pre_arrival_7d")[];
}) {
  const { data } = await db
    .from("offers")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      name: o.name,
      category: o.category ?? "food",
      price_cents: o.price ?? 10_000_00,
      cost_cents: o.cost ?? 4_000_00,
      daily_capacity: o.cap ?? null,
      segments: o.segments ?? [],
      windows: o.windows ?? ["mid_stay"],
    })
    .select("id")
    .single()
    .throwOnError();
  return data!.id;
}
/** Cada prueba en su unidad: dos estadías no pueden compartir noches. */
let n = 0;
async function guest(
  from = -1,
  nights = 4,
  status: "checked_in" | "confirmed" = "checked_in",
) {
  const { data: u } = await db
    .from("units")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      unit_type_id: h.typeId,
      name: `Extra ${++n}`,
    })
    .select("id")
    .single()
    .throwOnError();
  return seedInHouse(db, h, { from, nights, status, unitId: u!.id });
}
const order = (
  stay: OfferStay,
  offerId: string,
  o: {
    ref?: string;
    payment?: "folio" | "mercadopago";
    quantity?: number;
  } = {},
) =>
  placeOrder(db, stay, {
    offerId,
    quantity: o.quantity ?? 1,
    payment: o.payment ?? "folio",
    note: "A las 9",
    ref: o.ref ?? `guest:${crypto.randomUUID()}`,
    checkInTime: "14:00",
  });
const reservation = async (id: string) =>
  (
    await db
      .from("reservations")
      .select("total_cents, paid_cents, extras_revenue_cents")
      .eq("id", id)
      .single()
      .throwOnError()
  ).data!;

beforeAll(async () => {
  h = await createWebHotel(db);
  other = await createWebHotel(db);
  owner = await createTestUser(db, "ofertas");
  stranger = await createTestUser(db, "ofertas-otro");
  await db
    .from("memberships")
    .insert([
      { user_id: owner.id, org_id: h.orgId, role: "owner" },
      { user_id: stranger.id, org_id: other.orgId, role: "owner" },
    ])
    .throwOnError();
}, 120_000);
afterAll(async () => {
  await deleteTestUsers(db, [owner, stranger]);
  await deleteWebHotel(db, h);
  await deleteWebHotel(db, other);
}, 60_000);

describe("aceptar una oferta", () => {
  it("suma a la cuenta una sola vez, crea la tarea y la marca como aceptada", async () => {
    const id = await offer({ name: "Picada" });
    const s = await guest();
    const stay = stayOf(s);
    const before = await reservation(s.reservationId);
    await recordShown(db, stay, {
      offerId: id,
      window: "mid_stay",
      segment: "parejas",
      channel: "guest_app",
    });
    const ref = `guest:${crypto.randomUUID()}`;
    const r = await Promise.all([
      order(stay, id, { ref, quantity: 2 }),
      order(stay, id, { ref, quantity: 2 }),
    ]);
    expect(r.every((x) => x.ok)).toBe(true);
    expect(r[0]).toMatchObject({ totalCents: 20_000_00 });
    expect((await order(stay, id, { ref })).ok).toBe(true);
    const after = await reservation(s.reservationId);
    expect(after.total_cents - before.total_cents).toBe(20_000_00);
    expect(after.extras_revenue_cents - before.extras_revenue_cents).toBe(
      20_000_00,
    );
    const { data: orders } = await db
      .from("orders")
      .select("id, total_cents")
      .eq("reservation_id", s.reservationId);
    expect(orders).toHaveLength(1);
    const { data: tasks } = await db
      .from("tasks")
      .select("title, details")
      .eq("source_ref", `order:${orders![0]!.id}`);
    expect(tasks).toEqual([
      { title: "Preparar: Picada x2", details: "A las 9" },
    ]);
    const { data: i } = await db
      .from("offer_impressions")
      .select("accepted, revenue_cents")
      .eq("reservation_id", s.reservationId);
    expect(i).toEqual([{ accepted: true, revenue_cents: 20_000_00 }]);
    const { data: ev } = await db
      .from("events")
      .select("name")
      .eq("guest_id", s.guestId)
      .in("name", ["order_placed", "offer_accepted"]);
    expect(ev!.map((e) => e.name).sort()).toEqual([
      "offer_accepted",
      "order_placed",
    ]);
    // Si el primer intento se cortó antes de la tarea, el reintento la crea.
    await db
      .from("tasks")
      .delete()
      .eq("source_ref", `order:${orders![0]!.id}`)
      .throwOnError();
    await order(stay, id, { ref });
    const { count } = await db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("source_ref", `order:${orders![0]!.id}`);
    expect(count).toBe(1);
    // Ya la pidió: no se le vuelve a ofrecer.
    expect(
      (await eligibleOffers(db, stay, new Date()))!.offers.some(
        (o) => o.id === id,
      ),
    ).toBe(false);
  });

  it("el último lugar se lo lleva uno solo, y sin cupo no se ofrece", async () => {
    const id = await offer({ name: "Cena con un solo lugar", cap: 1 });
    const [a, b] = [await guest(), await guest()];
    const r = await Promise.all([order(stayOf(a), id), order(stayOf(b), id)]);
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(
      r.filter(
        (x) => !x.ok && (x.error === "sin_cupo" || x.error === "no_disponible"),
      ),
    ).toHaveLength(1);
    const late = r[0]!.ok ? stayOf(b) : stayOf(a);
    expect(
      (await eligibleOffers(db, late, new Date()))!.offers.some(
        (o) => o.id === id,
      ),
    ).toBe(false);
    expect((await reservation(late.reservationId)).extras_revenue_cents).toBe(
      0,
    );
  });

  it("no se puede pedir la oferta de otro hotel, una apagada ni con la estadía cerrada", async () => {
    const s = await guest();
    expect(await order(stayOf(s), other.offers.breakfast)).toEqual({
      ok: false,
      error: "no_disponible",
    });
    const id = await offer({ name: "Apagada" });
    await db
      .from("offers")
      .update({ active: false })
      .eq("id", id)
      .throwOnError();
    expect(await order(stayOf(s), id)).toEqual({
      ok: false,
      error: "no_disponible",
    });
    expect(await order(stayOf(s, { status: "checked_out" }), id)).toEqual({
      ok: false,
      error: "cerrada",
    });
    const { error } = await db.rpc("place_guest_order", {
      p_reservation_id: s.reservationId,
      p_offer_id: other.offers.breakfast,
      p_quantity: 1,
      p_ref: "x",
      p_payment: "folio",
      p_date: h.today,
    });
    expect(error?.message).toContain("oferta_no_disponible");
  });

  it("con Mercado Pago queda en la cuenta, se paga una vez y un monto distinto no entra", async () => {
    const id = await offer({ name: "Masaje" });
    const s = await guest();
    const r = await order(stayOf(s), id, { payment: "mercadopago" });
    if (!r.ok) throw new Error(r.error);
    const link = await orderPaymentLink(db, r.orderId);
    expect(link?.url).toContain(`/g/${s.token}`);
    const pay = {
      orderId: r.orderId,
      amountCents: 10_000_00,
      currency: "ARS",
      paymentId: "test-1",
      simulated: true,
    };
    expect(await payOrder(db, { ...pay, amountCents: 1_00 })).toMatchObject({
      status: "rejected",
      reason: "monto",
    });
    const before = (await reservation(s.reservationId)).paid_cents;
    const two = await Promise.all([payOrder(db, pay), payOrder(db, pay)]);
    expect(two.some((x) => x.status === "order_paid")).toBe(true);
    expect((await payOrder(db, pay)).status).toBe("duplicate");
    expect((await reservation(s.reservationId)).paid_cents - before).toBe(
      10_000_00,
    );
  });

  it("anular lo saca de la cuenta, baja la tarea y libera el cupo", async () => {
    const id = await offer({ name: "Cabalgata con un lugar", cap: 1 });
    const s = await guest();
    const before = await reservation(s.reservationId);
    const r = await order(stayOf(s), id);
    if (!r.ok) throw new Error(r.error);
    for (let i = 0; i < 2; i++)
      await db
        .rpc("cancel_guest_order", {
          p_order_id: r.orderId,
          p_reason: "Llueve",
          p_user: owner.id,
        })
        .throwOnError();
    expect(await reservation(s.reservationId)).toEqual(before);
    const { data: t } = await db
      .from("tasks")
      .select("status")
      .eq("source_ref", `order:${r.orderId}`)
      .single();
    expect(t!.status).toBe("cancelled");
    expect(
      (await eligibleOffers(db, stayOf(s), new Date()))!.offers.some(
        (o) => o.id === id,
      ),
    ).toBe(true);
  });
});

describe("próxima oferta", () => {
  it("una por vez: recargar muestra la misma, y después de una queja no se empuja nada", async () => {
    const s = await guest();
    const stay = stayOf(s);
    const first = await nextOffers(db, stay);
    expect(first!.featured).not.toBeNull();
    await recordShown(db, stay, {
      offerId: first!.featured!.id,
      window: first!.window,
      segment: first!.segment,
      channel: "guest_app",
    });
    await recordShown(db, stay, {
      offerId: first!.featured!.id,
      window: first!.window,
      segment: first!.segment,
      channel: "guest_app",
    });
    for (let i = 0; i < 4; i++)
      expect((await nextOffers(db, stay))!.featured!.id).toBe(
        first!.featured!.id,
      );
    const { count } = await db
      .from("offer_impressions")
      .select("id", { count: "exact", head: true })
      .eq("reservation_id", s.reservationId);
    expect(count).toBe(1);
    await savePulse(db, stay, { score: 2, comment: "", today: h.today });
    const after = await nextOffers(db, stay);
    expect(after!.featured).toBeNull();
    expect(after!.others.length).toBeGreaterThan(0);
  });

  it("respeta para quién es, y la salida tardía solo si nadie entra ese día", async () => {
    const kids = await offer({
      name: "Tarde de chicos",
      segments: ["familias"],
    });
    const late = await offer({
      name: "Salida tardía",
      category: "late_checkout",
      windows: ["mid_stay"],
    });
    const s = await guest();
    const list = async (o: Partial<OfferStay> = {}) =>
      (await eligibleOffers(db, stayOf(s, o), new Date()))!.offers.map(
        (x) => x.id,
      );
    expect(await list()).not.toContain(kids);
    expect(await list({ children: 1 })).toContain(kids);
    expect(await list()).toContain(late);
    expect(await list({ unitId: null })).not.toContain(late);
    await seedInHouse(db, h, {
      from: 3,
      nights: 2,
      status: "confirmed",
      unitId: s.unitId,
    });
    expect(await list()).not.toContain(late);
  });

  it("el viaje manda una oferta elegida por el motor, sin precio, y queda registrada", async () => {
    const s = await guest(2, 3, "confirmed");
    await db
      .from("guests")
      .update({ email: `oferta-${h.run}@example.com` })
      .eq("id", s.guestId)
      .throwOnError();
    await db
      .from("consents")
      .insert({
        org_id: h.orgId,
        guest_id: s.guestId,
        kind: "marketing_email",
        granted: true,
        source: "test",
        text_shown: "Quiero recibir novedades",
      })
      .throwOnError();
    const at = localToUtc(h.today, "12:00", TZ);
    // Reservó ayer, a cualquier hora que corra la prueba.
    const booked = new Date(at.getTime() - 86_400_000).toISOString();
    await db
      .from("reservations")
      .update({ created_at: booked })
      .eq("id", s.reservationId)
      .throwOnError();
    await runJourneys(db, { propertyId: h.propertyId, now: at });
    const { data } = await db
      .from("offer_impressions")
      .select("channel, window, segment")
      .eq("reservation_id", s.reservationId);
    expect(data).toEqual([
      { channel: "email", window: "pre_arrival_72h", segment: "parejas" },
    ]);
  });
});

it("la web de reservas no muestra lo que no tiene cupo ese día", async () => {
  const id = await offer({
    name: "Cena web",
    cap: 1,
    windows: ["pre_arrival_7d"],
  });
  const has = async () =>
    (await loadWebOffers(db, h.propertyId, "ARS", h.day(5))).some(
      (o) => o.id === id,
    );
  expect(await has()).toBe(true);
  await db
    .from("orders")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      items: [{ offer_id: id, name: "Cena web", quantity: 1 }],
      total_cents: 1,
      currency: "ARS",
      service_date: h.day(5),
    })
    .throwOnError();
  expect(await has()).toBe(false);
});

it("un hotel no ve ni toca ofertas, pedidos ni lo mostrado de otro, y nadie usa las funciones directo", async () => {
  for (const table of ["offers", "orders", "offer_impressions"] as const) {
    const mine = await owner.client
      .from(table)
      .select("id")
      .eq("property_id", h.propertyId)
      .throwOnError();
    const theirs = await stranger.client
      .from(table)
      .select("id")
      .eq("property_id", h.propertyId)
      .throwOnError();
    expect(mine.data!.length, table).toBeGreaterThan(0);
    expect(theirs.data, table).toEqual([]);
  }
  const { data } = await stranger.client
    .from("offers")
    .update({ price_cents: 1 })
    .eq("property_id", h.propertyId)
    .select("id");
  expect(data ?? []).toEqual([]);
  expect(
    (await owner.client.rpc("offer_learning", { p_property_id: h.propertyId }))
      .error,
  ).not.toBeNull();
  expect(
    (
      await owner.client.rpc("cancel_guest_order", {
        p_order_id: crypto.randomUUID(),
        p_reason: "x",
        p_user: owner.id,
      })
    ).error,
  ).not.toBeNull();
});
