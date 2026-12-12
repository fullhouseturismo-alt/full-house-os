// Tarifas por rango contra fhos-dev: upsert por fecha que no pisa lo que no se manda, clave
// única de restricciones con plan y canal nulos, copia de temporada, ARI en outbox, aislamiento
// entre hoteles y el cotizador leyendo ajustes de canal y de medio de pago de la base.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { previewQuote } from "@/domain/booking/load";
import { applyRateRange, copySeason } from "@/domain/pms/rates";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";

const admin = adminClient();
const id = runId();
let orgA = "";
let orgB = "";
let propA = "";
let propB = "";
let typeA = "";
let typeB = "";
let planA = "";
let ownerA: TestUser | undefined;
let ownerB: TestUser | undefined;

beforeAll(async () => {
  const { data: orgs, error } = await admin
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Tarifas A ${id}`,
        slug: `tarifas-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Tarifas B ${id}`,
        slug: `tarifas-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug === `tarifas-a-${id}`)!.id;
  orgB = orgs.find((o) => o.slug === `tarifas-b-${id}`)!.id;
  const { data: props, error: pErr } = await admin
    .from("properties")
    .insert([
      {
        org_id: orgA,
        name: "Cabañas A",
        slug: `tarifas-hotel-a-${id}`,
        is_demo: true,
      },
      {
        org_id: orgB,
        name: "Cabañas B",
        slug: `tarifas-hotel-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, org_id");
  if (pErr) throw pErr;
  propA = props.find((p) => p.org_id === orgA)!.id;
  propB = props.find((p) => p.org_id === orgB)!.id;
  const { data: types } = await admin
    .from("unit_types")
    .insert([
      {
        org_id: orgA,
        property_id: propA,
        name: "Cabaña",
        max_adults: 4,
        max_children: 2,
        max_occupancy: 5,
      },
      {
        org_id: orgB,
        property_id: propB,
        name: "Cabaña B",
        max_adults: 2,
        max_children: 0,
        max_occupancy: 2,
      },
    ])
    .select("id, org_id");
  typeA = types!.find((t) => t.org_id === orgA)!.id;
  typeB = types!.find((t) => t.org_id === orgB)!.id;
  await admin.from("units").insert({
    org_id: orgA,
    property_id: propA,
    unit_type_id: typeA,
    name: "Cabaña 1",
  });
  const { data: plan } = await admin
    .from("rate_plans")
    .insert({
      org_id: orgA,
      property_id: propA,
      name: "Estándar",
      deposit_pct: 30,
    })
    .select("id")
    .single();
  planA = plan!.id;
  await admin.from("channel_adjustments").insert({
    org_id: orgA,
    property_id: propA,
    channel: "booking",
    adjustment_pct: 15,
  });
  await admin.from("payment_price_rules").insert({
    org_id: orgA,
    property_id: propA,
    method: "cash",
    adjustment_pct: -10,
  });
  ownerA = await createTestUser(admin, "tarifas-a");
  ownerB = await createTestUser(admin, "tarifas-b");
  const { error: mErr } = await admin.from("memberships").insert([
    { user_id: ownerA.id, org_id: orgA, role: "owner" },
    { user_id: ownerB.id, org_id: orgB, role: "owner" },
  ]);
  if (mErr) throw mErr;
});

afterAll(async () => {
  await deleteTestUsers(admin, [ownerA, ownerB]);
  if (orgA || orgB)
    await admin
      .from("organizations")
      .delete()
      .in("id", [orgA, orgB].filter(Boolean));
});

const rangeBase = () => ({
  propertyId: propA,
  unitTypeIds: [typeA],
  ratePlanId: planA,
  from: "2030-01-01",
  to: "2030-01-31",
  weekdays: [] as number[],
});

describe("applyRateRange", () => {
  it("el dueño carga precio del mes y después solo los viernes y sábados sin pisar adicionales", async () => {
    const db = ownerA!.client;
    const first = await applyRateRange(
      db,
      { ...rangeBase(), priceCents: 10_000_000, extraAdultCents: 2_000_000 },
      { ariDb: admin },
    );
    expect(first).toEqual({
      ok: true,
      value: { dates: 31, rateRows: 31, restrictionRows: 0 },
    });
    // 1/1/2030 es martes: viernes y sábados de enero 2030 son 8.
    const weekend = await applyRateRange(
      db,
      { ...rangeBase(), weekdays: [5, 6], priceCents: 13_000_000 },
      { ariDb: admin },
    );
    expect(weekend.ok && weekend.value.rateRows).toBe(8);
    const { data } = await admin
      .from("rates")
      .select("date, price_cents, extra_adult_cents")
      .eq("unit_type_id", typeA)
      .in("date", ["2030-01-04", "2030-01-07"])
      .order("date");
    expect(
      data!.map((r) => [
        r.date,
        Number(r.price_cents),
        Number(r.extra_adult_cents),
      ]),
    ).toEqual([
      ["2030-01-04", 13_000_000, 2_000_000],
      ["2030-01-07", 10_000_000, 2_000_000],
    ]);
  });

  it("adicionales sin precio en fechas sin tarifa: no escribe nada", async () => {
    const res = await applyRateRange(
      ownerA!.client,
      {
        ...rangeBase(),
        from: "2030-01-30",
        to: "2030-02-02",
        extraChildCents: 500_000,
      },
      { ariDb: admin },
    );
    expect(res).toEqual({ ok: false, error: "falta_precio" });
  });

  it("restricciones generales y por canal conviven, y se actualizan sin duplicar", async () => {
    const db = ownerA!.client;
    const one = {
      ...rangeBase(),
      ratePlanId: null,
      from: "2030-01-10",
      to: "2030-01-10",
    };
    expect(
      (await applyRateRange(db, { ...one, minNights: 3 }, { ariDb: admin })).ok,
    ).toBe(true);
    expect(
      (
        await applyRateRange(
          db,
          { ...one, closedToArrival: true },
          { ariDb: admin },
        )
      ).ok,
    ).toBe(true);
    expect(
      (
        await applyRateRange(
          db,
          { ...one, channel: "booking", closed: true },
          { ariDb: admin },
        )
      ).ok,
    ).toBe(true);
    const { data } = await admin
      .from("restrictions")
      .select("channel, min_nights, closed_to_arrival, closed")
      .eq("unit_type_id", typeA)
      .eq("date", "2030-01-10")
      .order("channel", { nullsFirst: true });
    expect(data).toEqual([
      { channel: null, min_nights: 3, closed_to_arrival: true, closed: false },
      {
        channel: "booking",
        min_nights: null,
        closed_to_arrival: false,
        closed: true,
      },
    ]);
  });

  it("encola la actualización de ARI", async () => {
    const { data } = await admin
      .from("outbox")
      .select("payload")
      .eq("org_id", orgA)
      .eq("kind", "channex_ari");
    expect(data!.length).toBeGreaterThan(0);
  });

  it("otro hotel no puede cargar tarifas en este", async () => {
    const res = await applyRateRange(
      ownerB!.client,
      { ...rangeBase(), priceCents: 1 },
      { ariDb: admin },
    );
    expect(res.ok).toBe(false);
    const mixed = await applyRateRange(
      ownerA!.client,
      { ...rangeBase(), unitTypeIds: [typeA, typeB], priceCents: 1 },
      { ariDb: admin },
    );
    expect(mixed).toEqual({ ok: false, error: "tipo_invalido" });
  });
});

describe("cotizador contra la base", () => {
  it("usa el ajuste de Booking, el descuento en efectivo y la restricción del canal", async () => {
    const base = {
      propertyId: propA,
      unitTypeId: typeA,
      checkIn: "2030-01-06",
      checkOut: "2030-01-08",
      adults: 2,
      children: 0,
      today: "2029-12-01",
      now: new Date("2029-12-01T15:00:00Z"),
    };
    const direct = await previewQuote(admin, base);
    expect(direct.ok && direct.totalCents).toBe(20_000_000);
    expect(direct.ok && direct.paymentOptions[0]).toMatchObject({
      method: "cash",
      totalCents: 18_000_000,
    });
    const booking = await previewQuote(admin, { ...base, channel: "booking" });
    // 2 x 100.000 x 1,15 = 230.000
    expect(booking.ok && booking.totalCents).toBe(23_000_000);
    // El 10/1 está cerrado solo para Booking y pide mínima de 3 en general.
    const closed = await previewQuote(admin, {
      ...base,
      checkIn: "2030-01-09",
      checkOut: "2030-01-12",
      channel: "booking",
    });
    expect(closed).toMatchObject({ ok: false, reason: "closed" });
  });
});

describe("copySeason", () => {
  it("copia enero 2030 a enero 2031 (mismo día de la semana) con +10 %", async () => {
    const res = await copySeason(
      ownerA!.client,
      {
        propertyId: propA,
        from: "2030-01-01",
        to: "2030-01-31",
        targetFrom: "2030-12-31",
        ratePct: 10,
      },
      { ariDb: admin },
    );
    expect(res.ok && res.value).toMatchObject({
      offsetDays: 364,
      rateRows: 31,
      restrictionRows: 2,
    });
    const { data } = await admin
      .from("rates")
      .select("date, price_cents")
      .eq("unit_type_id", typeA)
      .in("date", ["2031-01-03", "2031-01-06"])
      .order("date");
    // 4/1/2030 (viernes, 130.000) -> 3/1/2031 (viernes) 143.000; 7/1/2030 (100.000) -> 6/1/2031 110.000
    expect(data!.map((r) => [r.date, Number(r.price_cents)])).toEqual([
      ["2031-01-03", 14_300_000],
      ["2031-01-06", 11_000_000],
    ]);
  });
});
