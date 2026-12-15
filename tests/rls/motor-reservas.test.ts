// Reserva web contra la base: empezar, pagar, fecha tomada mientras se paga, un solo recordatorio,
// consentimientos, origen de la visita y que un hotel no vea ni venda lo de otro.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { listWebBookings } from "@/domain/booking-engine/admin";
import { loadWebProperty } from "@/domain/booking-engine/property";
import {
  startWebBooking,
  type StartInput,
} from "@/domain/booking-engine/start";
import { settleDeposit, type DepositNotices } from "@/domain/pms/deposit";
import { cancelReservation, createReservation } from "@/domain/pms/inventory";
import { prepaidExtras } from "@/domain/booking-engine/confirm";
import { depositNotices } from "@/integrations/deposit-notices";
import { localToUtc } from "@/lib/dates";
import { runAbandonedBookings } from "@/trigger/abandoned-bookings";
import { runQuoteFollowups } from "@/trigger/quote-followups";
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
let ownerB: TestUser;
let n = 0;

beforeAll(async () => {
  // Ningún email sale de una prueba, aunque el entorno tenga Resend prendido.
  vi.stubEnv("RESEND_MODE", "mock");
  [a, b] = await Promise.all([createWebHotel(db), createWebHotel(db)]);
  ownerB = await createTestUser(db, "web-owner");
  const { error } = await db
    .from("memberships")
    .insert({ user_id: ownerB.id, org_id: b.orgId, role: "owner" });
  if (error) throw error;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUsers(db, [ownerB]);
  await deleteWebHotel(db, a);
  await deleteWebHotel(db, b);
});
beforeEach(() => void n++);

const phone = () =>
  `+549351${String(5_000_000 + n * 1000 + Math.floor(Math.random() * 999)).padStart(7, "0")}`;

async function input(
  h: WebHotel,
  from: number,
  patch: Partial<StartInput> = {},
): Promise<StartInput> {
  return {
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
      email: `ana-${h.run}-${n}@example.com`,
      phone: phone(),
    },
    consents: { email: false, whatsapp: false },
    attribution: {},
    ...patch,
  };
}
async function start(i: StartInput): Promise<string> {
  const r = await startWebBooking(db, i);
  if (!r.ok) throw new Error(r.error);
  return r.quoteId;
}
const pay = (
  quoteId: string,
  notices: DepositNotices = depositNotices(db),
  amountCents = NIGHT_CENTS * 2 * 0.3,
) =>
  settleDeposit(
    db,
    {
      quoteId,
      provider: "mercadopago",
      providerPaymentId: `mock-${quoteId}`,
      amountCents,
      currency: "ARS",
      simulated: true,
      appBaseUrl: "https://app.test",
    },
    notices,
  );
const followup = async (quoteId: string) =>
  (await db.from("quote_followups").select("*").eq("quote_id", quoteId)).data!;
/** Mediodía de mañana: ya pasaron las 2 horas y está dentro del horario de envío. */
const noon = (h: WebHotel) => localToUtc(h.day(1), "12:00");

describe("reserva web", () => {
  it("con la seña paga queda confirmada en el calendario, con extras, beneficio y anuncio", async () => {
    const i = await input(a, 5, {
      extras: [
        { offerId: a.offers.breakfast, quantity: 2 },
        { offerId: a.offers.wine, quantity: 1 },
      ],
      consents: { email: true, whatsapp: false },
      attribution: {
        anonymousId: `visita-${a.run}`,
        utm: {
          utm_source: "instagram",
          utm_campaign: "verano",
          utm_content: "pileta",
        },
        clickIds: { fbclid: `clic-${a.run}` },
      },
    });
    const quoteId = await start(i);
    // Todavía no es una reserva: solo tiene la fecha guardada (ver fecha-guardada.test.ts).
    expect(
      (await db.from("reservations").select("id").eq("quote_id", quoteId)).data,
    ).toEqual([]);
    const { data: q } = await db
      .from("quotes")
      .select("*")
      .eq("id", quoteId)
      .single();
    expect(q).toMatchObject({
      created_by_type: "web",
      status: "sent",
      total_cents: NIGHT_CENTS * 2,
      // 30% del alojamiento más los desayunos enteros. El vino se paga en el hotel y no cuenta.
      deposit_cents: 88_000_00,
    });
    expect(q!.extras).toMatchObject([
      { offer_id: a.offers.breakfast, with_deposit: true },
      { offer_id: a.offers.wine, with_deposit: false },
    ]);
    const { data: consents } = await db
      .from("consents")
      .select("kind, granted, text_shown")
      .eq("guest_id", q!.guest_id!);
    expect(consents!.map((c) => c.kind).sort()).toEqual([
      "data_processing",
      "marketing_email",
    ]);
    expect(consents!.every((c) => c.granted && c.text_shown)).toBe(true);

    expect((await pay(quoteId, undefined, 88_000_00)).status).toBe("confirmed");
    const { data: r } = await db
      .from("reservations")
      .select("*, reservation_units(unit_id)")
      .eq("quote_id", quoteId)
      .single();
    expect(r).toMatchObject({
      status: "confirmed",
      channel: "direct_web",
      paid_cents: 88_000_00,
      room_revenue_cents: NIGHT_CENTS * 2,
      total_cents: NIGHT_CENTS * 2 + 48_000_00,
      balance_cents: 160_000_00,
    });
    expect(r!.reservation_units).toHaveLength(1);
    expect(r!.special_requests).toContain("desayuno para dos");
    const { data: orders } = await db
      .from("orders")
      .select("total_cents")
      .eq("reservation_id", r!.id);
    expect(orders).toEqual([{ total_cents: 48_000_00 }]);
    const { data: prep } = await db
      .from("tasks")
      .select("details")
      .eq("source_ref", `web-extras:${quoteId}`)
      .single();
    expect(prep!.details).toContain(
      "Desayuno serrano: ya está pago, se cobró con la seña",
    );
    expect(prep!.details).toContain("Vino de bienvenida: se paga en el hotel");
    const { data: ev } = await db
      .from("events")
      .select("name, ad_platform, campaign_id, ad_id")
      .eq("org_id", a.orgId)
      .eq("dedup_key", `reservation_confirmed:${r!.id}`)
      .single();
    expect(ev).toMatchObject({
      ad_platform: "meta",
      campaign_id: "verano",
      ad_id: "pileta",
    });
    expect(await followup(quoteId)).toMatchObject([
      { status: "cancelled", cancel_reason: "paid" },
    ]);
    // Avisa a los canales de venta que hay un lugar menos.
    const { count } = await db
      .from("outbox")
      .select("id", { count: "exact", head: true })
      .eq("org_id", a.orgId)
      .eq("kind", "channex_ari");
    expect(count).toBeGreaterThan(0);
    // El aviso repetido del mismo pago no hace nada dos veces.
    expect((await pay(quoteId)).status).toBe("duplicate");
    expect(
      (await db.from("orders").select("id").eq("reservation_id", r!.id)).data,
    ).toHaveLength(1);
  });

  it("si cancela, no queda nada para preparar y la plata de los extras sigue registrada", async () => {
    const quoteId = await start(
      await input(a, 60, {
        extras: [{ offerId: a.offers.breakfast, quantity: 1 }],
      }),
    );
    expect((await pay(quoteId, undefined, 74_000_00)).status).toBe("confirmed");
    const { data: r } = await db
      .from("reservations")
      .select("id, quotes(extras)")
      .eq("quote_id", quoteId)
      .single();
    expect(prepaidExtras(r!.quotes!.extras)).toBe(14_000_00);
    const c = await cancelReservation(db, r!.id, "Cambió de planes", {
      source: "system",
    });
    expect(c.ok).toBe(true);
    const { data: after } = await db
      .from("reservations")
      .select("status, paid_cents, orders(status), tasks(status)")
      .eq("id", r!.id)
      .single();
    expect(after).toEqual({
      status: "cancelled",
      paid_cents: 74_000_00,
      orders: [{ status: "cancelled" }],
      tasks: [{ status: "cancelled" }],
    });
  });

  it("el hotel decide por extra, y lo ya empezado no cambia", async () => {
    const extras = [
      { offerId: b.offers.breakfast, quantity: 1 },
      { offerId: b.offers.wine, quantity: 1 },
    ];
    const set = async (id: string, v: boolean | null) => {
      const { error } = await db
        .from("offers")
        .update({ pay_at_property: v })
        .eq("id", id);
      if (error) throw error;
    };
    const deposit = async (id: string) =>
      (await db.from("quotes").select("deposit_cents").eq("id", id).single())
        .data!.deposit_cents;
    const before = await start(await input(b, 70, { extras }));
    await set(b.offers.breakfast, true);
    await set(b.offers.wine, false);
    const after = await start(await input(b, 74, { extras }));
    expect(await deposit(before)).toBe(74_000_00);
    expect(await deposit(after)).toBe(80_000_00);
    await set(b.offers.breakfast, null);
    await set(b.offers.wine, null);
    // Sin recordatorios pendientes para las pruebas que siguen.
    await db.from("quotes").delete().in("id", [before, after]);
  });

  it("si se le vence el tiempo y la fecha se ocupa no hay doble venta: guarda el pago, avisa y alerta", async () => {
    const first = await start(await input(a, 10));
    await expireHold(db, first);
    const second = await start(await input(a, 11));
    await expireHold(db, second);
    expect((await pay(first)).status).toBe("confirmed");
    const told: string[] = [];
    const out = await pay(second, {
      guest: async () => ({ sent: true }),
      manager: async (m) => void told.push(m.kind),
      booking: async (m) => {
        told.push(m.kind);
        return { sent: true };
      },
    });
    expect(out.status).toBe("no_room");
    expect(told).toEqual(["overbooking", "no_room"]);
    expect(
      (await db.from("reservations").select("id").eq("quote_id", second)).data,
    ).toEqual([]);
    expect(
      (await db.from("payments").select("amount_cents").eq("quote_id", second))
        .data,
    ).toHaveLength(1);
    const { data: tasks } = await db
      .from("tasks")
      .select("priority")
      .eq("property_id", a.propertyId)
      .eq("type", "overbooking");
    expect(tasks).toEqual([{ priority: "urgent" }]);
  });

  it("no deja empezar sin lugar, con datos rotos, ni con unidad, tarifa o extra de otro hotel", async () => {
    const reserved = await createReservation(
      db,
      {
        propertyId: a.propertyId,
        unitTypeId: a.typeId,
        checkIn: a.day(20),
        checkOut: a.day(22),
        channel: "direct_phone",
        status: "confirmed",
      },
      { source: "system" },
    );
    expect(reserved.ok).toBe(true);
    const err = async (p: Promise<StartInput>) => {
      const r = await startWebBooking(db, await p);
      return r.ok ? "ok" : r.error;
    };
    expect(await err(input(a, 20))).toBe("unavailable");
    const g = (await input(a, 25)).guest;
    expect(await err(input(a, 25, { guest: { ...g, email: "ana@" } }))).toBe(
      "email",
    );
    expect(await err(input(a, 25, { guest: { ...g, phone: "123" } }))).toBe(
      "phone",
    );
    expect(await err(input(a, 25, { guest: { ...g, lastName: " " } }))).toBe(
      "name",
    );
    expect(await err(input(a, 25, { unitTypeId: b.typeId }))).toBe("invalid");
    expect(await err(input(a, 25, { ratePlanId: b.planId }))).toBe("invalid");
    expect(
      await err(
        input(a, 25, {
          extras: [{ offerId: b.offers.breakfast, quantity: 1 }],
        }),
      ),
    ).toBe("invalid");
    expect(
      await err(
        input(a, 25, {
          extras: [{ offerId: a.offers.breakfast, quantity: 1.5 }],
        }),
      ),
    ).toBe("invalid");
    expect(
      await err(
        input(a, 25, {
          stay: {
            checkIn: a.day(25),
            checkOut: a.day(27),
            adults: 6,
            children: 0,
          },
        }),
      ),
    ).toBe("unavailable");
  });
});

describe("reserva sin terminar", () => {
  it("manda un solo recordatorio, aunque corra muchas veces y aunque empiece otra reserva", async () => {
    const i = await input(a, 30);
    const first = await start(i);
    const again = await start({
      ...i,
      stay: { ...i.stay, checkIn: a.day(33), checkOut: a.day(35) },
    });
    expect(await followup(first)).toMatchObject([
      { status: "cancelled", cancel_reason: "replaced" },
    ]);
    // Los seguimientos del vendedor no lo tocan.
    const only = { propertyId: a.propertyId };
    await runQuoteFollowups(db, new Date(), only);
    expect((await runAbandonedBookings(db, new Date(), only)).sent).toBe(0);

    const at = noon(a);
    const runs = await Promise.all([
      runAbandonedBookings(db, at, only),
      runAbandonedBookings(db, at, only),
    ]);
    expect(runs[0].sent + runs[1].sent).toBe(1);
    expect((await runAbandonedBookings(db, at, only)).sent).toBe(0);
    const [f] = await followup(again);
    expect(f).toMatchObject({ status: "sent", channel: "email" });
    expect(f!.body).toContain(`/r/${a.slug}/reserva/${again}`);
    const { data: log } = await db
      .from("contact_log")
      .select("decision, source, purpose")
      .eq("id", f!.contact_log_id!)
      .single();
    expect(log).toEqual({
      decision: "sent",
      source: "abandoned_booking",
      purpose: "relationship",
    });

    const third = await start({
      ...i,
      stay: { ...i.stay, checkIn: a.day(36), checkOut: a.day(38) },
    });
    expect((await runAbandonedBookings(db, at, only)).sent).toBe(0);
    expect(await followup(third)).toMatchObject([
      { status: "skipped", skip_reason: "already_reminded" },
    ]);
  });

  it("respeta la baja, la fecha ocupada y a quien ya reservó por otro lado", async () => {
    const only = { propertyId: b.propertyId };
    const opted = await start(await input(b, 5));
    const gid = async (q: string) =>
      (await db.from("quotes").select("guest_id").eq("id", q).single()).data!
        .guest_id!;
    await db.from("suppressions").insert({
      org_id: b.orgId,
      guest_id: await gid(opted),
      channel: "email",
      reason: "unsubscribe",
    });
    const taken = await start(
      await input(b, 10, {
        guest: {
          firstName: "Leo",
          lastName: "Dos",
          email: `leo-${b.run}@example.com`,
          phone: phone(),
        },
      }),
    );
    const other = await start(
      await input(b, 15, {
        guest: {
          firstName: "Sol",
          lastName: "Tres",
          email: `sol-${b.run}@example.com`,
          phone: phone(),
        },
      }),
    );
    await expireHold(db, taken);
    for (const r of [
      { from: 10, guestId: null },
      { from: 40, guestId: await gid(other) },
    ])
      expect(
        (
          await createReservation(
            db,
            {
              propertyId: b.propertyId,
              unitTypeId: b.typeId,
              checkIn: b.day(r.from),
              checkOut: b.day(r.from + 2),
              channel: "direct_phone",
              status: "confirmed",
              guestId: r.guestId,
            },
            { source: "system" },
          )
        ).ok,
      ).toBe(true);
    const out = await runAbandonedBookings(db, noon(b), only);
    expect(out).toMatchObject({ sent: 0, skipped: 2, cancelled: 1, failed: 0 });
    expect(await followup(opted)).toMatchObject([
      { status: "skipped", skip_reason: "suppressed" },
    ]);
    expect(await followup(taken)).toMatchObject([
      { status: "skipped", skip_reason: "no_longer_available" },
    ]);
    expect(await followup(other)).toMatchObject([{ status: "cancelled" }]);
  });
});

describe("aislamiento", () => {
  it("el dueño de un hotel no ve las reservas web de otro y alguien sin login no ve ninguna", async () => {
    expect(
      (await listWebBookings(ownerB.client, b.propertyId)).length,
    ).toBeGreaterThan(0);
    expect(await listWebBookings(ownerB.client, a.propertyId)).toEqual([]);
    const { data } = await anonClient()
      .from("quotes")
      .select("id")
      .eq("created_by_type", "web");
    expect(data ?? []).toEqual([]);
  });

  it("nadie sube fotos a la carpeta pública salteando el panel", async () => {
    const file = new Blob([new Uint8Array([255, 216, 255])], {
      type: "image/jpeg",
    });
    for (const c of [anonClient(), ownerB.client]) {
      const { error } = await c.storage
        .from("property-photos")
        .upload(`${a.propertyId}/x.jpg`, file);
      expect(error).not.toBeNull();
    }
  });

  it("sin publicar, la web de reservas no existe", async () => {
    expect(await loadWebProperty(db, "channex-certificacion")).toBeNull();
    expect(await loadWebProperty(db, "no-existe")).toBeNull();
  });
});
