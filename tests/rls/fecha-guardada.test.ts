// Fecha guardada 15 minutos mientras se paga la seña en la web, contra la base: ocupa el lugar, cierra
// Channex y lo reabre, se libera sola, el link de Mercado Pago vence a la misma hora, un pago tardío
// pasa por el segundo chequeo, una venta de OTA tiene prioridad y un hotel no ve lo de otro.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { loadWebProperty } from "@/domain/booking-engine/property";
import { listWebBookings } from "@/domain/booking-engine/admin";
import {
  startWebBooking,
  type StartInput,
} from "@/domain/booking-engine/start";
import { previewQuote } from "@/domain/booking/load";
import { provisionChannexProperty } from "@/domain/channels/channex-provision";
import { dispatchAriOutbox } from "@/domain/channels/channex-push";
import { loadIcalExport } from "@/domain/channels/ical-export";
import { settleDeposit } from "@/domain/pms/deposit";
import {
  activeHold,
  HOLD_MINUTES,
  holdForQuote,
  MAX_HOLDS_PER_IP,
} from "@/domain/pms/hold";
import { createReservation } from "@/domain/pms/inventory";
import { ChannexClient } from "@/integrations/channex/client";
import { sharedMockServer } from "@/integrations/channex/mock";
import { createDepositLink } from "@/integrations/mercadopago/checkout";
import { processMercadoPagoNotification } from "@/integrations/mercadopago/webhook";
import { runAbandonedBookings } from "@/trigger/abandoned-bookings";
import {
  adminClient,
  anonClient,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  expireHold,
  NIGHT_CENTS,
  type WebHotel,
} from "../helpers/web-hotel";

const db = adminClient();
let a: WebHotel;
let b: WebHotel;
let ownerA: TestUser;
let ownerB: TestUser;
let n = 0;
const told: string[] = [];
const notices = {
  guest: async () => ({ sent: true }),
  manager: async (m: { kind: string }) => void told.push(m.kind),
  booking: async (m: { kind: string }) => {
    told.push(m.kind);
    return { sent: true };
  },
};

beforeAll(async () => {
  vi.stubEnv("RESEND_MODE", "mock");
  [a, b] = await Promise.all([createWebHotel(db), createWebHotel(db)]);
  [ownerA, ownerB] = await Promise.all([
    createTestUser(db, "hold-a"),
    createTestUser(db, "hold-b"),
  ]);
  const { error } = await db.from("memberships").insert([
    { user_id: ownerA.id, org_id: a.orgId, role: "owner" },
    { user_id: ownerB.id, org_id: b.orgId, role: "owner" },
  ]);
  if (error) throw error;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUsers(db, [ownerA, ownerB]);
  await deleteWebHotel(db, a);
  await deleteWebHotel(db, b);
});
beforeEach(() => {
  n++;
  told.length = 0;
});

async function begin(
  h: WebHotel,
  from: number,
  patch: Partial<StartInput> = {},
) {
  return startWebBooking(db, {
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
      email: `hold-${h.run}-${n}-${from}@example.com`,
      phone: `+549351${5_000_000 + Math.floor(Math.random() * 999_999)}`,
    },
    consents: { email: false, whatsapp: false },
    attribution: {},
    ...patch,
  });
}
async function start(
  h: WebHotel,
  from: number,
  patch: Partial<StartInput> = {},
) {
  const r = await begin(h, from, patch);
  if (!r.ok) throw new Error(r.error);
  return r.quoteId;
}
const pay = (quoteId: string) =>
  settleDeposit(
    db,
    {
      quoteId,
      provider: "mercadopago",
      providerPaymentId: `mock-${quoteId}`,
      amountCents: NIGHT_CENTS * 0.6,
      currency: "ARS",
      simulated: true,
      appBaseUrl: "https://app.test",
    },
    notices,
  );
const reserve = (
  h: WebHotel,
  from: number,
  channel: "direct_phone" | "booking",
) =>
  createReservation(
    db,
    {
      propertyId: h.propertyId,
      unitTypeId: h.typeId,
      checkIn: h.day(from),
      checkOut: h.day(from + 2),
      channel,
      status: "confirmed",
    },
    { source: "system" },
  );
const free = async (h: WebHotel, from: number) =>
  (
    await db.rpc("inventory_free", {
      p_unit_type_id: h.typeId,
      p_check_in: h.day(from),
      p_check_out: h.day(from + 2),
    })
  ).data;

describe("la fecha queda guardada 15 minutos", () => {
  it("nadie más la puede tomar, vence a los 15 minutos y al pagar pasa a ser la reserva", async () => {
    const before = Date.now();
    const q = await start(a, 5);
    const hold = (await activeHold(db, q))!;
    const minutes = (Date.parse(hold.expiresAt) - before) / 60_000;
    expect(minutes).toBeGreaterThan(HOLD_MINUTES - 0.2);
    expect(minutes).toBeLessThan(HOLD_MINUTES + 0.2);
    expect(await free(a, 5)).toBe(0);
    expect(await reserve(a, 6, "direct_phone")).toMatchObject({
      ok: false,
      error: "sin_lugar",
    });
    expect(await begin(a, 5)).toEqual({ ok: false, error: "unavailable" });
    // Ensuciaría los números del hotel: todavía no es una reserva.
    expect(
      (
        await db
          .from("reservations")
          .select("id")
          .eq("property_id", a.propertyId)
      ).data,
    ).toEqual([]);
    // Volver a pedirla no estira el tiempo.
    expect(await holdForQuote(db, q)).toEqual({
      ok: true,
      expiresAt: hold.expiresAt,
    });

    expect((await pay(q)).status).toBe("confirmed");
    expect(
      (await db.from("inventory_blocks").select("id").eq("quote_id", q)).data,
    ).toEqual([]);
    const { data: r } = await db
      .from("reservations")
      .select("status, reservation_units(active)")
      .eq("quote_id", q)
      .single();
    expect(r).toEqual({
      status: "confirmed",
      reservation_units: [{ active: true }],
    });
    // Paga, no se puede volver a guardar.
    expect(await holdForQuote(db, q)).toEqual({
      ok: false,
      error: "cotizacion_invalida",
    });
  });

  it("vencida se libera sola, sin ninguna tarea; el pago tardío pasa por el segundo chequeo", async () => {
    const late = await start(a, 10);
    const lost = await start(a, 14);
    await expireHold(db, late);
    await expireHold(db, lost);
    expect(await free(a, 10)).toBe(1);
    // Todavía hay lugar: entra igual.
    expect((await pay(late)).status).toBe("confirmed");
    // Otra persona la tomó: no hay doble venta, se avisa y queda una tarea.
    expect((await reserve(a, 14, "direct_phone")).ok).toBe(true);
    told.length = 0;
    expect((await pay(lost)).status).toBe("no_room");
    expect(told).toEqual(["overbooking", "no_room"]);
  });

  it("si cambia de fechas suelta las anteriores, y lo suyo no le aparece ocupado", async () => {
    const first = await start(a, 20);
    const mine = {
      propertyId: a.propertyId,
      unitTypeId: a.typeId,
      checkIn: a.day(20),
      checkOut: a.day(22),
      adults: 2,
      children: 0,
      channel: "direct_web" as const,
      today: a.today,
    };
    expect((await previewQuote(db, mine)).ok).toBe(false);
    expect((await previewQuote(db, { ...mine, holdQuoteId: first })).ok).toBe(
      true,
    );
    // Mismas fechas, otra vez: sigue siendo una sola.
    const second = await start(a, 20, { previousQuoteId: first });
    const third = await start(a, 24, { previousQuoteId: second });
    expect(await free(a, 20)).toBe(1);
    expect(await free(a, 24)).toBe(0);
    // La de otro hotel no se toca.
    const other = await start(b, 24, { previousQuoteId: third });
    expect(await activeHold(db, third)).not.toBeNull();
    expect(await activeHold(db, other)).not.toBeNull();
  });

  it("no se puede cerrar el hotel sin pagar: tope por conexión y por reserva", async () => {
    const attribution = { ip: "203.0.113.7" };
    for (let i = 0; i < MAX_HOLDS_PER_IP; i++)
      await start(b, 30 + i * 2, { attribution });
    expect(await begin(b, 50, { attribution })).toEqual({
      ok: false,
      error: "busy",
    });
    expect(
      (await begin(b, 50, { attribution: { ip: "203.0.113.8" } })).ok,
    ).toBe(true);

    const q = await start(b, 60);
    for (let i = 0; i < 4; i++) {
      await expireHold(db, q);
      expect((await holdForQuote(db, q)).ok).toBe(true);
    }
    await expireHold(db, q);
    expect(await holdForQuote(db, q)).toEqual({
      ok: false,
      error: "demasiados_intentos",
    });
  });

  it("el recordatorio espera si la persona está pagando", async () => {
    const q = await start(a, 60);
    const past = new Date(Date.now() - 60_000).toISOString();
    await db.from("quote_followups").update({ due_at: past }).eq("quote_id", q);
    const out = await runAbandonedBookings(db, new Date(), {
      propertyId: a.propertyId,
    });
    expect(out).toMatchObject({ sent: 0, rescheduled: 1 });
    const { data: f } = await db
      .from("quote_followups")
      .select("status, due_at")
      .eq("quote_id", q)
      .single();
    expect(f!.status).toBe("scheduled");
    expect(Date.parse(f!.due_at)).toBeGreaterThan(
      Date.parse((await activeHold(db, q))!.expiresAt),
    );
  });
});

describe("canales de venta", () => {
  it("cierra la fecha en Channex mientras dura y la reabre sola si no paga", async () => {
    const mock = sharedMockServer();
    const port = new ChannexClient("k", "https://channex.mock", {
      fetch: mock.fetch,
      backoffMs: 0,
      retries: 1,
    });
    const p = await provisionChannexProperty(db, port, a.propertyId);
    const room = p.roomTypes[0]!.externalId;
    // Conectado a Channex, la disponibilidad se confirma con el último envío: se deja el origen interno.
    await db
      .from("properties")
      .update({ source_of_truth: "internal" })
      .eq("id", a.propertyId);
    const send = (now?: Date) =>
      dispatchAriOutbox(db, port, { quietSeconds: 0, orgId: a.orgId, now });
    const sent = (day: number) => mock.availability.get(room)?.get(a.day(day));
    await db.from("outbox").delete().eq("org_id", a.orgId);

    const q = await start(a, 30);
    const { data: rows } = await db
      .from("outbox")
      .select("next_attempt_at")
      .eq("org_id", a.orgId)
      .eq("kind", "channex_ari")
      .order("next_attempt_at");
    const expires = Date.parse((await activeHold(db, q))!.expiresAt);
    expect(rows).toHaveLength(2);
    expect(Date.parse(rows![1]!.next_attempt_at)).toBe(expires + 10_000);

    expect((await send()).sent).toBe(1);
    expect([sent(30), sent(31)]).toEqual([0, 0]);
    // El pedido de reabrir espera su hora.
    expect((await send()).rows).toBe(0);
    await expireHold(db, q);
    expect((await send(new Date(expires + 11_000))).sent).toBe(1);
    expect([sent(30), sent(31)]).toEqual([1, 1]);

    // Si pagó, al llegar esa hora sigue cerrada.
    const paid = await start(a, 34);
    expect((await pay(paid)).status).toBe("confirmed");
    await send(new Date(Date.now() + 16 * 60_000));
    expect([sent(34), sent(35)]).toEqual([0, 0]);
  });

  it("una reserva de OTA ya vendida tiene prioridad sobre una fecha sin pagar", async () => {
    const q = await start(b, 70);
    expect((await reserve(b, 70, "booking")).ok).toBe(true);
    expect(await activeHold(db, q)).toBeNull();
    const { data: log } = await db
      .from("audit_log")
      .select("diff")
      .eq("org_id", b.orgId)
      .eq("action", "web_hold_yielded");
    expect(log).toMatchObject([{ diff: { quote_id: q, channel: "booking" } }]);
    expect((await pay(q)).status).toBe("no_room");
    // Si la OTA igual no entra, la fecha guardada queda como estaba.
    const kept = await start(b, 74);
    const { data: unit } = await db
      .from("units")
      .select("id")
      .eq("unit_type_id", b.typeId)
      .single();
    await db.from("inventory_blocks").insert({
      org_id: b.orgId,
      property_id: b.propertyId,
      unit_type_id: b.typeId,
      unit_id: unit!.id,
      starts_on: b.day(75),
      ends_on: b.day(76),
      source: "maintenance",
    });
    expect((await reserve(b, 74, "booking")).ok).toBe(false);
    expect(await activeHold(db, kept)).not.toBeNull();
  });

  it("no viaja por iCal: las plataformas lo leen cada varias horas", async () => {
    const q = await start(a, 40);
    const { data: unit } = await db
      .from("units")
      .select("id")
      .eq("unit_type_id", a.typeId)
      .single();
    const { data: feed, error } = await db
      .from("ical_feeds")
      .insert({
        org_id: a.orgId,
        property_id: a.propertyId,
        unit_type_id: a.typeId,
        unit_id: unit!.id,
        direction: "export",
      })
      .select("export_token")
      .single();
    if (error) throw error;
    const days = async () =>
      (await loadIcalExport(db, feed.export_token!))!.events.map(
        (e) => e.startsOn,
      );
    expect(await days()).not.toContain(a.day(40));
    await pay(q);
    expect(await days()).toContain(a.day(40));
  });
});

describe("link de Mercado Pago", () => {
  it("vence con la fecha guardada, se renueva con ella y reconoce un pago por el link viejo", async () => {
    vi.stubEnv("MP_MODE", "test");
    vi.stubEnv("MP_ACCESS_TOKEN_TEST", "APP_USR-prueba");
    const created: { id: string; expiration_time: string }[] = [];
    const orders = new Map<string, object>();
    const fake = {
      backoffMs: 0,
      fetch: async (url: string, init?: RequestInit) => {
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body)) as {
            expiration_time: string;
          };
          const id = `ORDHOLD${a.run.toUpperCase()}${created.length}`;
          created.push({ id, expiration_time: body.expiration_time });
          return Response.json({
            id,
            status: "created",
            checkout_url: `https://mp.test/${id}`,
          });
        }
        return Response.json(orders.get(url.split("/v1/orders/")[1]!) ?? {});
      },
    };
    try {
      const q = await start(a, 50);
      const link = (await createDepositLink(db, q, fake))!;
      expect(link.expiresAt).toBe((await activeHold(db, q))!.expiresAt);
      expect(created[0]!.expiration_time).toMatch(/^PT1(4M\d{1,2}S|5M)$/);
      // Recargar la página no crea otra orden.
      expect((await createDepositLink(db, q, fake))!.url).toBe(link.url);
      expect(created).toHaveLength(1);

      await expireHold(db, q);
      expect(await createDepositLink(db, q, fake)).toBeNull();
      expect((await holdForQuote(db, q)).ok).toBe(true);
      expect((await createDepositLink(db, q, fake))!.url).not.toBe(link.url);
      expect(created).toHaveLength(2);

      await expireHold(db, q);
      const old = created[0]!.id;
      orders.set(old, {
        id: old,
        status: "processed",
        external_reference: q,
        currency: "ARS",
        transactions: {
          payments: [
            { id: `PAY${a.run}`, status: "processed", paid_amount: "60000.00" },
          ],
        },
      });
      const out = await processMercadoPagoNotification(
        db,
        { query: { data_id: old, type: "order" }, request_id: null, body: {} },
        { ...fake, notices },
      );
      expect(out.status).toBe("confirmed");
    } finally {
      vi.stubEnv("MP_MODE", "mock");
    }
  });
});

describe("aislamiento", () => {
  it("cada hotel ve solo sus fechas guardadas y nadie las crea salteando el servidor", async () => {
    const q = await start(a, 80);
    const read = async (c: TestUser["client"]) =>
      (await c.from("inventory_blocks").select("id").eq("quote_id", q)).data ??
      [];
    expect(await read(ownerA.client)).toHaveLength(1);
    expect(await read(ownerB.client)).toEqual([]);
    expect(await read(anonClient())).toEqual([]);
    expect(
      (await listWebBookings(ownerA.client, a.propertyId)).find(
        (x) => x.id === q,
      )?.holdUntil,
    ).toBeTruthy();
    for (const c of [ownerA.client, ownerB.client, anonClient()])
      expect(
        (await c.rpc("hold_inventory", { p_quote_id: q, p_minutes: 60 })).error,
      ).not.toBeNull();
  });
});
