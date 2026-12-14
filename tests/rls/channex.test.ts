// Channex contra la base, con Channex simulado en memoria (nada sale a la red). Cubre la lista de
// certificación de Channex: aprovisionamiento idempotente, sincronización completa (2 pedidos),
// cambios de un día y de varias tarifas en un solo envío, restricciones, disponibilidad después
// de una reserva, caída de Channex con reintento, límite por minuto, sin conexión (omitido),
// webhook firmado e inválido, reserva nueva, repetida, modificada, cancelada, con varias
// habitaciones, sin mapear, y choque con el candado (se registra con alerta, nunca doble venta).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addDays } from "@/domain/channels/channex-ari";
import { provisionChannexProperty } from "@/domain/channels/channex-provision";
import {
  dispatchAriOutbox,
  fullSync,
  reportedAvailability,
  todayIn,
  FULL_SYNC_DAYS,
} from "@/domain/channels/channex-push";
import { createReservation, enqueueAriPush } from "@/domain/pms/inventory";
import { applyRateRange, type RateRangeInput } from "@/domain/pms/rates";
import { ChannexClient } from "@/integrations/channex/client";
import { sharedMockServer } from "@/integrations/channex/mock";
import { channexNotices } from "@/integrations/channex/notices";
import { signChannex } from "@/integrations/channex/signature";
import { pullBookingFeed } from "@/integrations/channex/webhook";
import { adminClient, runId } from "../helpers/supabase";

const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => pending.push(fn()),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const db = adminClient();
const id = runId();
const SECRET = `secreto-channex-${id}`;
const mock = sharedMockServer();
const port = new ChannexClient("k", "https://channex.mock", {
  fetch: mock.fetch,
  backoffMs: 0,
  retries: 1,
});
const envBefore = { ...process.env };
const revisionIds: string[] = [];

let orgA: string;
let orgB: string;
let propA: string;
let propB: string;
let twin: string;
let double: string;
let bar: string;
let bb: string;
let twinUnit: string;
let extProp: string;
let rtTwin: string;
let rtDouble: string;
let rpDoubleBar: string;
let rpTwinBar: string;
let rpDoubleBb: string;
let today: string;

const d = (n: number) => addDays(today, n);
const deps = () => ({ port, notices: channexNotices(db) });
const pull = () => pullBookingFeed(db, deps(), extProp);

async function clearOutbox() {
  await db.from("outbox").delete().eq("org_id", orgA).eq("kind", "channex_ari");
}

async function postWebhook(
  body: unknown,
  headers: Record<string, string> | "signed",
) {
  const { NextRequest } = await import("next/server");
  const route = await import("@/app/api/webhooks/channex/route");
  const raw = JSON.stringify(body);
  const ts = String(Math.floor(Date.now() / 1000));
  const h =
    headers === "signed"
      ? {
          "x-hmac-timestamp": ts,
          "x-hmac-signature-256": signChannex(SECRET, ts, raw),
        }
      : headers;
  const res = await route.POST(
    new NextRequest("http://x/api/webhooks/channex", {
      method: "POST",
      headers: { "content-type": "application/json", ...h },
      body: raw,
    }),
  );
  await Promise.all(pending.splice(0));
  return res;
}

function revision(attrs: {
  bookingId?: string;
  status?: "new" | "modified" | "cancelled";
  rooms: {
    rt: string;
    rp: string;
    from: string;
    to: string;
    amount: string;
    adults?: number;
  }[];
  amount?: string;
  commission?: string;
  ota?: string;
  propertyId?: string;
}) {
  const rev = mock.addRevision({
    property_id: attrs.propertyId ?? extProp,
    booking_id: attrs.bookingId,
    status: attrs.status ?? "new",
    unique_id: `BDC-${id}-${mock.revisions.length}`,
    ota_reservation_code: `${id}${mock.revisions.length}`,
    ota_name: attrs.ota ?? "Booking.com",
    currency: "ARS",
    amount: attrs.amount ?? null,
    ota_commission: attrs.commission ?? null,
    arrival_date: attrs.rooms[0]?.from,
    departure_date: attrs.rooms[0]?.to,
    customer: {
      name: "Marta",
      surname: `Prueba ${id}`,
      mail: `marta-${id}@example.com`,
      phone: "1234",
    },
    rooms: attrs.rooms.map((r) => ({
      room_type_id: r.rt,
      rate_plan_id: r.rp,
      checkin_date: r.from,
      checkout_date: r.to,
      amount: r.amount,
      occupancy: { adults: r.adults ?? 2, children: 0, infants: 0 },
    })),
  });
  revisionIds.push(rev.id);
  return rev;
}

async function roomsOf(bookingId: string) {
  const { data } = await db
    .from("reservations")
    .select("*, reservation_units(unit_id, active)")
    .like("channex_booking_id", `${bookingId}%`)
    .order("channex_booking_id");
  return data ?? [];
}

beforeAll(async () => {
  process.env.CHANNEX_MODE = "mock";
  process.env.CHANNEX_WEBHOOK_SECRET = SECRET;
  process.env.TRANSCRIBE_INLINE = "1"; // sin Trigger.dev: procesa en el momento

  const { data: orgs, error } = await db
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Channex A ${id}`,
        slug: `channex-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Channex B ${id}`,
        slug: `channex-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug.startsWith("channex-a"))!.id;
  orgB = orgs.find((o) => o.slug.startsWith("channex-b"))!.id;
  const { data: props } = await db
    .from("properties")
    .insert([
      {
        org_id: orgA,
        name: `Sierras ${id}`,
        slug: `channex-a-${id}`,
        is_demo: true,
      },
      {
        org_id: orgB,
        name: `Otro ${id}`,
        slug: `channex-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, org_id");
  propA = props!.find((p) => p.org_id === orgA)!.id;
  propB = props!.find((p) => p.org_id === orgB)!.id;
  const { data: types } = await db
    .from("unit_types")
    .insert([
      {
        org_id: orgA,
        property_id: propA,
        name: "Twin",
        max_adults: 2,
        max_occupancy: 2,
        sort_order: 1,
      },
      {
        org_id: orgA,
        property_id: propA,
        name: "Double",
        max_adults: 3,
        max_occupancy: 4,
        sort_order: 2,
      },
      {
        org_id: orgB,
        property_id: propB,
        name: "Cabaña",
        max_adults: 2,
        max_occupancy: 2,
        sort_order: 1,
      },
    ])
    .select("id, name, org_id");
  if (!types) throw new Error("No se crearon los tipos");
  twin = types!.find((t) => t.name === "Twin")!.id;
  double = types!.find((t) => t.name === "Double")!.id;
  const typeB = types!.find((t) => t.org_id === orgB)!.id;
  const { data: units } = await db
    .from("units")
    .insert([
      { org_id: orgA, property_id: propA, unit_type_id: twin, name: "T1" },
      { org_id: orgA, property_id: propA, unit_type_id: double, name: "D1" },
      { org_id: orgA, property_id: propA, unit_type_id: double, name: "D2" },
      { org_id: orgB, property_id: propB, unit_type_id: typeB, name: "B1" },
    ])
    .select("id, name");
  twinUnit = units!.find((u) => u.name === "T1")!.id;
  const { data: plans } = await db
    .from("rate_plans")
    .insert([
      { org_id: orgA, property_id: propA, name: "Best Available Rate" },
      { org_id: orgA, property_id: propA, name: "Bed & Breakfast" },
    ])
    .select("id, name");
  bar = plans!.find((p) => p.name === "Best Available Rate")!.id;
  bb = plans!.find((p) => p.name === "Bed & Breakfast")!.id;
  today = todayIn("America/Argentina/Buenos_Aires");
  const rates = [];
  for (let i = 0; i < 70; i++)
    for (const [t, p, base] of [
      [twin, bar, 100_000_00],
      [twin, bb, 120_000_00],
      [double, bar, 110_000_00],
      [double, bb, 130_000_00],
    ] as const)
      rates.push({
        org_id: orgA,
        property_id: propA,
        unit_type_id: t,
        rate_plan_id: p,
        date: d(i),
        price_cents: base + (i % 7) * 1_000_00,
        extra_adult_cents: 20_000_00,
      });
  const { error: rErr } = await db.from("rates").insert(rates);
  if (rErr) throw rErr;
});

afterAll(async () => {
  for (const k of [
    "CHANNEX_MODE",
    "CHANNEX_WEBHOOK_SECRET",
    "TRANSCRIBE_INLINE",
  ])
    if (envBefore[k] === undefined) delete process.env[k];
    else process.env[k] = envBefore[k];
  if (revisionIds.length)
    await db
      .from("webhook_events")
      .delete()
      .eq("provider", "channex")
      .in(
        "external_id",
        revisionIds.map((r) => `revision:${r}`),
      );
  for (const org of [orgA, orgB])
    if (org) await db.from("outbox").delete().eq("org_id", org);
  await db
    .from("organizations")
    .delete()
    .in("id", [orgA, orgB].filter(Boolean));
});

describe("aprovisionamiento", () => {
  it("crea propiedad, tipos y un plan por plan y tipo, y es idempotente", async () => {
    const first = await provisionChannexProperty(db, port, propA);
    extProp = first.externalPropertyId;
    expect(first.propertyCreated).toBe(true);
    expect(first.roomTypes).toHaveLength(2);
    expect(first.ratePlans).toHaveLength(4);
    rtTwin = first.roomTypes.find((r) => r.unitTypeId === twin)!.externalId;
    rtDouble = first.roomTypes.find((r) => r.unitTypeId === double)!.externalId;
    rpDoubleBar = first.ratePlans.find(
      (r) => r.unitTypeId === double && r.ratePlanId === bar,
    )!.externalId;
    rpTwinBar = first.ratePlans.find(
      (r) => r.unitTypeId === twin && r.ratePlanId === bar,
    )!.externalId;
    rpDoubleBb = first.ratePlans.find((r) => r.unitTypeId === double && r.ratePlanId === bb)!.externalId;
    expect(mock.roomTypes.get(rtDouble)).toMatchObject({
      count_of_rooms: 2,
      occ_adults: 3,
    });
    expect(mock.ratePlans.get(rpDoubleBar)).toMatchObject({
      sell_mode: "per_person",
    });

    const again = await provisionChannexProperty(db, port, propA);
    expect(again.externalPropertyId).toBe(extProp);
    expect(again.propertyCreated).toBe(false);
    expect(
      [...again.roomTypes, ...again.ratePlans].every((r) => !r.created),
    ).toBe(true);
    const { count } = await db
      .from("channel_mappings")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propA);
    expect(count).toBe(6);
    const { data: conn } = await db
      .from("channel_connections")
      .select("status, external_property_id")
      .eq("property_id", propA)
      .single();
    expect(conn).toEqual({ status: "active", external_property_id: extProp });
  });
});

describe("envío de ARI", () => {
  it("1: sincronización completa en 2 pedidos (disponibilidad y tarifas)", async () => {
    const before = mock.calls.length;
    const r = await fullSync(db, port, propA);
    expect(r.status).toBe("ok");
    const calls = mock.calls.slice(before).filter((c) => c.method === "POST");
    expect(calls.map((c) => c.path).sort()).toEqual([
      "/availability",
      "/restrictions",
    ]);
    expect(mock.availability.get(rtTwin)?.get(d(10))).toBe(1);
    expect(mock.availability.get(rtDouble)?.get(d(10))).toBe(2);
    expect(mock.availability.get(rtTwin)?.get(d(FULL_SYNC_DAYS - 1))).toBe(1);
    // Plan por persona: 3 adultos = base + adicional.
    const day = mock.restrictions.get(rpDoubleBar)?.get(d(0));
    expect(day?.rates).toEqual([
      { occupancy: 1, rate: "110000.00" },
      { occupancy: 2, rate: "110000.00" },
      { occupancy: 3, rate: "130000.00" },
    ]);
    // Sin tarifa cargada (más allá de 70 días): cerrado.
    expect(mock.restrictions.get(rpTwinBar)?.get(d(100))?.stop_sell).toBe(true);
  });

  it("2, 3 y 5: cambios de un día en varias tarifas y restricciones salen en un solo envío", async () => {
    await clearOutbox();
    // Por el mismo camino que el editor de tarifas (applyRateRange encola scope "rates").
    const edit = (over: Partial<RateRangeInput>) =>
      applyRateRange(db, {
        propertyId: propA,
        unitTypeIds: [twin],
        ratePlanId: bar,
        from: d(21),
        to: d(21),
        weekdays: [],
        ...over,
      });
    for (const r of [
      await edit({ priceCents: 333_00 }),
      await edit({ unitTypeIds: [double], ratePlanId: bb, from: d(29), to: d(29), priceCents: 456_23 }),
      await edit({ from: d(23), to: d(23), minNights: 3 }),
      await edit({ unitTypeIds: [double], ratePlanId: null, from: d(24), to: d(24), closed: true, closedToArrival: true, maxNights: 4 }),
    ])
      expect(r.ok).toBe(true);
    const before = mock.calls.length;
    const s = await dispatchAriOutbox(db, port, { quietSeconds: 0, orgId: orgA });
    expect(s).toMatchObject({ rows: 4, properties: 1, sent: 1 });
    const posts = mock.calls.slice(before).filter((c) => c.method === "POST");
    // Prueba 3 de la certificación: un solo pedido, a /restrictions, y nada a /availability.
    expect(posts.map((c) => c.path)).toEqual(["/restrictions"]);
    // Solo las celdas que cambiaron: B&B de Twin no viaja.
    const sentValues = (posts[0].body as { values: { rate_plan_id: string; date?: string; date_from?: string }[] }).values;
    expect(sentValues.map((v) => [v.rate_plan_id, v.date ?? v.date_from]).sort()).toEqual(
      [
        [rpTwinBar, d(21)],
        [rpTwinBar, d(23)],
        [rpDoubleBar, d(24)],
        [rpDoubleBb, d(24)],
        [rpDoubleBb, d(29)],
      ].sort(),
    );
    expect(mock.restrictions.get(rpTwinBar)?.get(d(21))?.rates).toEqual([
      { occupancy: 1, rate: "333.00" },
      { occupancy: 2, rate: "333.00" },
    ]);
    expect(mock.restrictions.get(rpTwinBar)?.get(d(23))?.min_stay_arrival).toBe(
      3,
    );
    expect(mock.restrictions.get(rpDoubleBar)?.get(d(24))).toMatchObject({
      stop_sell: true,
      closed_to_arrival: true,
      max_stay: 4,
    });
    const { data: rows } = await db
      .from("outbox")
      .select("status")
      .eq("org_id", orgA)
      .eq("kind", "channex_ari");
    expect(rows?.every((r) => r.status === "sent")).toBe(true);
  });

  it("9: una reserva propia baja la disponibilidad en Channex", async () => {
    await clearOutbox();
    const r = await createReservation(
      db,
      {
        propertyId: propA,
        unitTypeId: twin,
        checkIn: d(30),
        checkOut: d(32),
        channel: "direct_web",
        status: "confirmed",
        isDemo: true,
      },
      { source: "panel" },
    );
    expect(r.ok).toBe(true);
    const before = mock.calls.length;
    await dispatchAriOutbox(db, port, { quietSeconds: 0, orgId: orgA });
    // Una reserva solo cambia disponibilidad: no se reenvían tarifas.
    expect(
      mock.calls.slice(before).filter((c) => c.method === "POST").map((c) => c.path),
    ).toEqual(["/availability"]);
    expect(mock.availability.get(rtTwin)?.get(d(30))).toBe(0);
    expect(mock.availability.get(rtTwin)?.get(d(31))).toBe(0);
    expect(mock.availability.get(rtTwin)?.get(d(32))).toBe(1);
    const reported = await reportedAvailability(db, port, propA, d(30), d(32));
    expect(reported?.get(`${twin}:${d(30)}`)).toBe(0);
  });

  it("caída de Channex: queda para reintentar con espera y después sale", async () => {
    await clearOutbox();
    await enqueueAriPush(db, orgA, propA, [double], d(40), d(41));
    mock.failures.push({ status: 503 }, { status: 503 });
    const s = await dispatchAriOutbox(db, port, { quietSeconds: 0, orgId: orgA });
    expect(s.failed).toBe(1);
    const { data: row } = await db
      .from("outbox")
      .select("status, attempts, next_attempt_at, last_error")
      .eq("org_id", orgA)
      .eq("kind", "channex_ari")
      .single();
    expect(row).toMatchObject({ status: "failed", attempts: 1 });
    expect(new Date(row!.next_attempt_at).getTime()).toBeGreaterThan(
      Date.now(),
    );
    expect(row!.last_error).toContain("503");
    const { data: conn } = await db
      .from("channel_connections")
      .select("last_error")
      .eq("property_id", propA)
      .single();
    expect(conn?.last_error).toContain("503");
    const { count } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propA)
      .eq("name", "channel_sync_failed");
    expect(count).toBe(1);

    const later = await dispatchAriOutbox(db, port, {
      orgId: orgA,
      now: new Date(Date.now() + 10 * 60_000),
    });
    expect(later.sent).toBe(1);
    const { data: conn2 } = await db
      .from("channel_connections")
      .select("last_error")
      .eq("property_id", propA)
      .single();
    expect(conn2?.last_error).toBeNull();
  });

  it("sin conexión con Channex: el pedido se marca omitido, sin error", async () => {
    await enqueueAriPush(db, orgB, propB, [], d(1), d(2));
    const s = await dispatchAriOutbox(db, port, { quietSeconds: 0, orgId: orgB });
    expect(s.skipped).toBe(1);
    const { data: row } = await db
      .from("outbox")
      .select("status, response, last_error")
      .eq("org_id", orgB)
      .single();
    expect(row).toMatchObject({ status: "sent", last_error: null });
    expect(row?.response).toMatchObject({ omitido: expect.any(String) });
  });

  it("espera unos segundos sin cambios para juntar los del editor en un solo pedido", async () => {
    await clearOutbox();
    await enqueueAriPush(db, orgA, propA, [twin], d(45), d(45), { scope: "rates", ratePlanIds: [bar] });
    const before = mock.calls.length;
    const s = await dispatchAriOutbox(db, port, { quietSeconds: 30, orgId: orgA });
    expect(s).toMatchObject({ waiting: 1, sent: 0 });
    expect(mock.calls.length).toBe(before);
    const later = await dispatchAriOutbox(db, port, { quietSeconds: 30, orgId: orgA, now: new Date(Date.now() + 31_000) });
    expect(later.sent).toBe(1);
  });

  it("12: con el límite por minuto lleno, espera a la próxima vuelta", async () => {
    await clearOutbox();
    const { data: conn } = await db
      .from("channel_connections")
      .select("id")
      .eq("property_id", propA)
      .single();
    const { data: fake } = await db
      .from("ari_sync_log")
      .insert(
        Array.from({ length: 8 }, () => ({
          org_id: orgA,
          property_id: propA,
          connection_id: conn!.id,
          kind: "push_delta",
          status: "ok",
          items: 1,
          response: { calls: { availability: 1, restrictions: 1 } },
        })),
      )
      .select("id");
    await enqueueAriPush(db, orgA, propA, [twin], d(50), d(50));
    const before = mock.calls.length;
    const s = await dispatchAriOutbox(db, port, { quietSeconds: 0, orgId: orgA });
    expect(s.deferred).toBe(1);
    expect(mock.calls.length).toBe(before);
    const { data: row } = await db
      .from("outbox")
      .select("status")
      .eq("org_id", orgA)
      .eq("kind", "channex_ari")
      .single();
    expect(row?.status).toBe("pending");
    await db
      .from("ari_sync_log")
      .delete()
      .in(
        "id",
        fake!.map((f) => f.id),
      );
    await clearOutbox();
  });
});

describe("reservas entrantes", () => {
  let bookingId: string;

  it("rechaza un webhook con firma inválida y no guarda nada", async () => {
    const rev = revision({
      rooms: [
        {
          rt: rtDouble,
          rp: rpDoubleBar,
          from: d(40),
          to: d(42),
          amount: "300000.00",
        },
      ],
    });
    const body = {
      event: "booking",
      property_id: extProp,
      payload: {
        booking_id: rev.booking_id,
        revision_id: rev.id,
        property_id: extProp,
      },
      timestamp: new Date().toISOString(),
    };
    const res = await postWebhook(body, {
      "x-hmac-timestamp": String(Math.floor(Date.now() / 1000)),
      "x-hmac-signature-256": "00ff",
    });
    expect(res.status).toBe(401);
    const res2 = await postWebhook(body, {});
    expect(res2.status).toBe(401);
    const { count } = await db
      .from("webhook_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "channex")
      .eq("external_id", `revision:${rev.id}`);
    expect(count).toBe(0);
    rev.acked = true; // que el feed no la tome en las pruebas siguientes
  });

  it("11 nueva: entra por el webhook firmado, se guarda por el candado y recién después el ack", async () => {
    const rev = revision({
      rooms: [
        {
          rt: rtDouble,
          rp: rpDoubleBar,
          from: d(40),
          to: d(42),
          amount: "300000.00",
        },
      ],
      amount: "300000.00",
      commission: "45000.00",
    });
    bookingId = rev.booking_id;
    const body = {
      event: "booking",
      property_id: extProp,
      payload: {
        booking_id: bookingId,
        revision_id: rev.id,
        property_id: extProp,
      },
      timestamp: new Date().toISOString(),
    };
    const res = await postWebhook(body, "signed");
    expect(res.status).toBe(200);
    const rooms = await roomsOf(bookingId);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      status: "confirmed",
      channel: "booking",
      check_in: d(40),
      check_out: d(42),
      total_cents: 300_000_00,
      currency: "ARS",
      rate_plan_id: bar,
    });
    expect(Number(rooms[0].ota_commission_pct)).toBe(15);
    expect(rooms[0].reservation_units).toHaveLength(1);
    expect(rev.acked).toBe(true);
    const { count } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propA)
      .eq("name", "ota_reservation_received");
    expect(count).toBe(1);

    // Aviso repetido: no duplica.
    const again = await postWebhook(body, "signed");
    expect(await again.json()).toMatchObject({ duplicate: true });
    // Y si el ack no hubiera llegado, el feed la trae de nuevo: se confirma sin crear nada.
    rev.acked = false;
    await pull();
    expect(rev.acked).toBe(true);
    expect(await roomsOf(bookingId)).toHaveLength(1);
  });

  it("11 modificada: mueve fechas y actualiza montos", async () => {
    const rev = revision({
      bookingId,
      status: "modified",
      rooms: [
        {
          rt: rtDouble,
          rp: rpDoubleBar,
          from: d(41),
          to: d(44),
          amount: "420000.00",
          adults: 3,
        },
      ],
      amount: "420000.00",
      commission: "63000.00",
    });
    await pull();
    const rooms = await roomsOf(bookingId);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      check_in: d(41),
      check_out: d(44),
      total_cents: 420_000_00,
      adults: 3,
    });
    expect(rev.acked).toBe(true);
  });

  it("11 cancelada: libera las noches", async () => {
    const rev = revision({
      bookingId,
      status: "cancelled",
      rooms: [
        { rt: rtDouble, rp: rpDoubleBar, from: d(41), to: d(44), amount: "0" },
      ],
    });
    await pull();
    const rooms = await roomsOf(bookingId);
    expect(rooms[0].status).toBe("cancelled");
    expect(
      rooms[0].reservation_units.every((u: { active: boolean }) => !u.active),
    ).toBe(true);
    expect(rev.acked).toBe(true);
    // Una cancelación repetida tampoco cambia nada.
    revision({ bookingId, status: "cancelled", rooms: [] });
    await pull();
    expect((await roomsOf(bookingId))[0].status).toBe("cancelled");
  });

  it("varias habitaciones: una reserva por habitación, en grupo", async () => {
    const rev = revision({
      rooms: [
        {
          rt: rtDouble,
          rp: rpDoubleBar,
          from: d(55),
          to: d(57),
          amount: "200000.00",
        },
        {
          rt: rtDouble,
          rp: rpDoubleBar,
          from: d(55),
          to: d(57),
          amount: "200000.00",
        },
      ],
      amount: "430000.00",
    });
    await pull();
    const rooms = await roomsOf(rev.booking_id);
    expect(rooms.map((r) => r.channex_booking_id)).toEqual([
      rev.booking_id,
      `${rev.booking_id}#2`,
    ]);
    expect(rooms[0].group_id).toBeTruthy();
    expect(rooms[1].group_id).toBe(rooms[0].group_id);
    // Lo que no es de las habitaciones (servicios) va en la primera.
    expect(rooms[0].total_cents).toBe(230_000_00);
    expect(rooms[1].total_cents).toBe(200_000_00);
  });

  it("choque con el candado: se registra con alerta y tarea, sin unidad, y nunca hay doble venta", async () => {
    // La única Twin ya está vendida del 30 al 32 (reserva propia de antes).
    const rev = revision({
      ota: "Airbnb",
      rooms: [
        {
          rt: rtTwin,
          rp: rpTwinBar,
          from: d(30),
          to: d(32),
          amount: "200000.00",
        },
      ],
    });
    await clearOutbox();
    await pull();
    const rooms = await roomsOf(rev.booking_id);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]).toMatchObject({
      status: "confirmed",
      channel: "airbnb",
      unit_type_id: twin,
    });
    expect(rooms[0].reservation_units).toHaveLength(0);
    expect(rev.acked).toBe(true);

    const { data: units } = await db
      .from("reservation_units")
      .select("stay")
      .eq("unit_id", twinUnit)
      .eq("active", true);
    // La única Twin tiene una sola reserva activa en esas noches (la propia de antes).
    const overlapping = (units ?? []).filter((u) => {
      const [from, to] = String(u.stay)
        .replace(/[[\]()]/g, "")
        .split(",");
      return from < d(32) && to > d(30);
    });
    expect(overlapping).toHaveLength(1);
    const { data: alert } = await db
      .from("overbooking_alerts")
      .select("reservation_id, conflicting_reservation_id, resolution, notes")
      .eq("reservation_id", rooms[0].id)
      .single();
    expect(alert?.resolution).toBe("pending");
    expect(alert?.conflicting_reservation_id).toBeTruthy();
    expect(alert?.notes).toContain("Double");
    const { data: task } = await db
      .from("tasks")
      .select("type, priority")
      .eq("reservation_id", rooms[0].id)
      .single();
    expect(task).toEqual({ type: "overbooking", priority: "urgent" });
    const { count } = await db
      .from("outbox")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgA)
      .eq("kind", "channex_ari");
    expect(count).toBeGreaterThan(0);
    const { data: free } = await db.rpc("inventory_free", {
      p_unit_type_id: twin,
      p_check_in: d(30),
      p_check_out: d(32),
    });
    expect(free).toBeLessThan(1);
  });

  it("la función de choque se niega si hay lugar (no reemplaza al candado)", async () => {
    const { error } = await db.rpc("register_ota_overbooking", {
      p_property_id: propA,
      p_unit_type_id: double,
      p_check_in: d(65),
      p_check_out: d(66),
      p_reservation: { channel: "booking" },
    });
    expect(error?.message).toContain("hay_lugar");
  });

  it("habitación sin mapear: no se confirma a Channex y queda una tarea", async () => {
    const rev = revision({
      rooms: [
        {
          rt: crypto.randomUUID(),
          rp: crypto.randomUUID(),
          from: d(60),
          to: d(61),
          amount: "1.00",
        },
      ],
    });
    await pull();
    expect(rev.acked).toBe(false);
    expect(await roomsOf(rev.booking_id)).toHaveLength(0);
    const { data: ev } = await db
      .from("webhook_events")
      .select("processed_at, error")
      .eq("provider", "channex")
      .eq("external_id", `revision:${rev.id}`)
      .single();
    expect(ev?.processed_at).toBeNull();
    expect(ev?.error).toContain("Sin mapeo");
    const { count } = await db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("source_ref", `channex-unmapped:${rev.booking_id}`);
    expect(count).toBe(1);
    rev.acked = true;
  });
});
