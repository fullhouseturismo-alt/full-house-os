// Flujo de seña contra la base, con Mercado Pago simulado por fetch inyectado (nada sale a la
// red): firma válida e inválida, webhook repetido, pago aprobado que confirma y avisa, pago sin
// lugar que no confirma y deja alerta y tarea, transferencia confirmada, pago de prueba de la
// página simulada y pagos de otro alojamiento que no cruzan datos.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  confirmTransfer,
  settleDeposit,
  type DepositNotices,
} from "@/domain/pms/deposit";
import { signMercadoPago } from "@/integrations/mercadopago/signature";
import { processMercadoPagoNotification } from "@/integrations/mercadopago/webhook";
import type { Json } from "@/lib/supabase/database.types";
import { adminClient, runId } from "../helpers/supabase";

const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => pending.push(fn()),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => new Map() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const db = adminClient();
const id = runId();
const SECRET = `secreto-mp-${id}`;
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/mercadopago/${name}.json`, import.meta.url),
      "utf8",
    ),
  ) as Record<string, unknown>;

let orgA: string;
let orgB: string;
let propA: string;
let propB: string;
let typeA: string;
let typeB: string;
let guestA: string;
let convA: string;
let oppA: string;
const webhookIds: string[] = [];
const envBefore = { ...process.env };

// Respuestas de Mercado Pago por id de orden (lo que devolvería GET /v1/orders/{id}).
const orders = new Map<string, Record<string, unknown>>();
const mpCalls: string[] = [];
const realFetch = globalThis.fetch;

async function mpFetch(url: string): Promise<Response> {
  mpCalls.push(url);
  const orderId = url.split("/v1/orders/")[1] ?? "";
  const order = orders.get(orderId);
  return new Response(JSON.stringify(order ?? { message: "not found" }), {
    status: order ? 200 : 404,
    headers: { "Content-Type": "application/json" },
  });
}

function processedOrder(
  orderId: string,
  quoteId: string,
  paymentId: string,
  amount = "45000.00",
) {
  const o = fixture("order-processed");
  const tx = o.transactions as { payments: Record<string, unknown>[] };
  return {
    ...o,
    id: orderId,
    external_reference: quoteId,
    total_paid_amount: amount,
    transactions: {
      payments: [
        { ...tx.payments[0], id: paymentId, amount, paid_amount: amount },
      ],
    },
  };
}

/** Avisos que se anotan en memoria (para los casos donde no importa el canal real). */
function recordingNotices() {
  const guest: string[] = [];
  const manager: { kind: string; text: string }[] = [];
  const notices: DepositNotices = {
    guest: async (n) => {
      guest.push(n.text);
      return { sent: true };
    },
    manager: async (n) => {
      manager.push({ kind: n.kind, text: n.text });
    },
  };
  return { notices, guest, manager };
}

async function newQuote(opts: {
  org: string;
  prop: string;
  unitType: string;
  checkIn: string;
  checkOut: string;
  orderId?: string;
  guestId?: string | null;
  opportunityId?: string | null;
}) {
  const { data, error } = await db
    .from("quotes")
    .insert({
      org_id: opts.org,
      property_id: opts.prop,
      guest_id: opts.guestId ?? null,
      opportunity_id: opts.opportunityId ?? null,
      currency: "ARS",
      subtotal_cents: 150_000_00,
      total_cents: 150_000_00,
      deposit_cents: 45_000_00,
      items: {
        unit_type_id: opts.unitType,
        unit_type: "Cabaña",
        check_in: opts.checkIn,
        check_out: opts.checkOut,
        adults: 2,
        children: 0,
      } as NonNullable<Json>,
      availability_verified: true,
      valid_until: new Date(Date.now() + 48 * 3_600_000).toISOString(),
      status: "sent",
      created_by_type: "ai",
      mp_order_id: opts.orderId ?? null,
      payment_link: opts.orderId
        ? `https://www.mercadopago.com.ar/checkout/${opts.orderId}`
        : null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function postWebhook(
  body: Record<string, unknown>,
  dataId: string,
  signature: string | null,
) {
  const { NextRequest } = await import("next/server");
  const route = await import("@/app/api/webhooks/mercadopago/route");
  const requestId = `req-${id}-${Math.random().toString(16).slice(2)}`;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-request-id": requestId,
  };
  if (signature !== null)
    headers["x-signature"] =
      signature ||
      signMercadoPago({
        dataId,
        requestId,
        ts: String(Date.now()),
        secret: SECRET,
      });
  const res = await route.POST(
    new NextRequest(
      `http://x/api/webhooks/mercadopago?data.id=${dataId}&type=order`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      },
    ),
  );
  await Promise.all(pending.splice(0));
  return res;
}

beforeAll(async () => {
  process.env.MP_MODE = "test";
  process.env.MP_ACCESS_TOKEN_TEST = "APP_USR-falso-de-test";
  process.env.MP_WEBHOOK_SECRET = SECRET;
  process.env.TRANSCRIBE_INLINE = "1"; // sin Trigger.dev: procesa en el momento
  process.env.APP_URL = "https://app.test";
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return url.startsWith("https://api.mercadopago.com")
      ? mpFetch(url)
      : realFetch(input, init);
  });

  const { data: orgs, error } = await db
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Señas A ${id}`,
        slug: `senas-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Señas B ${id}`,
        slug: `senas-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug.startsWith("senas-a"))!.id;
  orgB = orgs.find((o) => o.slug.startsWith("senas-b"))!.id;
  const { data: props } = await db
    .from("properties")
    .insert([
      { org_id: orgA, name: "Cabañas A", slug: `senas-a-${id}`, is_demo: true },
      { org_id: orgB, name: "Cabañas B", slug: `senas-b-${id}`, is_demo: true },
    ])
    .select("id, org_id");
  propA = props!.find((p) => p.org_id === orgA)!.id;
  propB = props!.find((p) => p.org_id === orgB)!.id;
  const { data: types } = await db
    .from("unit_types")
    .insert([
      { org_id: orgA, property_id: propA, name: "Cabaña" },
      { org_id: orgB, property_id: propB, name: "Cabaña" },
    ])
    .select("id, org_id");
  typeA = types!.find((t) => t.org_id === orgA)!.id;
  typeB = types!.find((t) => t.org_id === orgB)!.id;
  // Una sola unidad por alojamiento: la segunda seña para las mismas noches no tiene lugar.
  await db.from("units").insert([
    { org_id: orgA, property_id: propA, unit_type_id: typeA, name: "A1" },
    { org_id: orgB, property_id: propB, unit_type_id: typeB, name: "B1" },
  ]);
  await db.from("integrations").insert({
    org_id: orgA,
    property_id: propA,
    provider: "whatsapp",
    status: "active",
    external_ids: { mode: "mock", phone_number_id: `senas-${id}` },
  });
  const { data: g } = await db
    .from("guests")
    .insert({ org_id: orgA, first_name: "Lucía", display_name: "Lucía" })
    .select("id")
    .single();
  guestA = g!.id;
  const { data: c } = await db
    .from("conversations")
    .insert({
      org_id: orgA,
      property_id: propA,
      guest_id: guestA,
      channel: "whatsapp",
      external_thread_id: `549351${id}`,
      last_inbound_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  convA = c!.id;
  const { data: o } = await db
    .from("opportunities")
    .insert({
      org_id: orgA,
      property_id: propA,
      guest_id: guestA,
      conversation_id: convA,
      unit_type_id: typeA,
      stage: "quoted",
    })
    .select("id")
    .single();
  oppA = o!.id;
});

afterAll(async () => {
  vi.unstubAllGlobals();
  for (const k of [
    "MP_MODE",
    "MP_ACCESS_TOKEN_TEST",
    "MP_WEBHOOK_SECRET",
    "TRANSCRIBE_INLINE",
    "APP_URL",
  ])
    if (envBefore[k] === undefined) delete process.env[k];
    else process.env[k] = envBefore[k];
  if (webhookIds.length)
    await db.from("webhook_events").delete().in("external_id", webhookIds);
  for (const org of [orgA, orgB]) {
    if (!org) continue;
    await db.from("outbox").delete().eq("org_id", org);
    await db.from("payments").delete().eq("org_id", org);
  }
  await db
    .from("organizations")
    .delete()
    .in("id", [orgA, orgB].filter(Boolean));
});

describe("webhook de Mercado Pago", () => {
  it("rechaza firma inválida o ausente y no guarda nada", async () => {
    const body = {
      ...fixture("notification-order-processed"),
      id: `bad-${id}`,
    };
    const bad = await postWebhook(body, "ORDX", "ts=1,v1=00ff");
    expect(bad.status).toBe(401);
    const missing = await postWebhook(body, "ORDX", null);
    expect(missing.status).toBe(401);
    const { count } = await db
      .from("webhook_events")
      .select("id", { count: "exact", head: true })
      .eq("provider", "mercadopago")
      .eq("external_id", `notif:bad-${id}`);
    expect(count).toBe(0);
  });

  it("pago aprobado: confirma la reserva, registra todo y avisa al huésped con su link", async () => {
    const orderId = `ORDTST${id.toUpperCase()}A1`;
    const quote = await newQuote({
      org: orgA,
      prop: propA,
      unitType: typeA,
      checkIn: "2031-03-10",
      checkOut: "2031-03-12",
      orderId,
      guestId: guestA,
      opportunityId: oppA,
    });
    orders.set(orderId, processedOrder(orderId, quote, `PAYTST${id}A1`));
    const notifId = `${id}-a1`;
    webhookIds.push(`notif:${notifId}`);
    const body = {
      ...fixture("notification-order-processed"),
      id: notifId,
      data: { id: orderId },
    };

    const res = await postWebhook(body, orderId, "");
    expect(res.status).toBe(200);
    expect(mpCalls.some((u) => u.endsWith(`/v1/orders/${orderId}`))).toBe(true);

    const { data: r } = await db
      .from("reservations")
      .select(
        "id, status, channel, paid_cents, total_cents, guest_token, opportunity_id",
      )
      .eq("quote_id", quote)
      .single();
    expect(r).toMatchObject({
      status: "confirmed",
      channel: "direct_whatsapp",
      paid_cents: 45_000_00,
      total_cents: 150_000_00,
      opportunity_id: oppA,
    });
    const { data: pay } = await db
      .from("payments")
      .select(
        "provider, provider_payment_id, amount_cents, status, reservation_id, folio_id",
      )
      .eq("quote_id", quote)
      .single();
    expect(pay).toMatchObject({
      provider: "mercadopago",
      provider_payment_id: `PAYTST${id}A1`,
      amount_cents: 45_000_00,
      status: "approved",
      reservation_id: r!.id,
    });
    const { data: folio } = await db
      .from("folios")
      .select("balance_cents, reservation_id")
      .eq("id", pay!.folio_id!)
      .single();
    expect(folio).toMatchObject({
      balance_cents: -45_000_00,
      reservation_id: r!.id,
    });
    const { data: q } = await db
      .from("quotes")
      .select("status, paid_at")
      .eq("id", quote)
      .single();
    expect(q!.status).toBe("paid");
    expect(q!.paid_at).not.toBeNull();
    const { data: opp } = await db
      .from("opportunities")
      .select("stage, won_at")
      .eq("id", oppA)
      .single();
    expect(opp!.stage).toBe("confirmed");
    expect(opp!.won_at).not.toBeNull();

    const { data: events } = await db
      .from("events")
      .select("name, confidence")
      .eq("org_id", orgA)
      .in("name", [
        "deposit_paid",
        "reservation_confirmed",
        "manager_notified",
      ]);
    expect(events).toEqual(
      expect.arrayContaining([
        { name: "deposit_paid", confidence: "verified" },
        { name: "reservation_confirmed", confidence: "verified" },
        expect.objectContaining({ name: "manager_notified" }),
      ]),
    );
    const { data: outbox } = await db
      .from("outbox")
      .select("kind, payload")
      .like("dedup_key", `%:deposit_paid:${quote}`);
    // Una por plataforma, sin datos personales.
    expect(outbox!.map((o) => o.kind).sort()).toEqual([
      "ga4_event",
      "google_click_conversion",
      expect.stringMatching(/^meta_capi_/),
      "tiktok_event",
    ]);
    expect(JSON.stringify(outbox)).not.toMatch(/@|\+549/);

    const { data: msgs } = await db
      .from("messages")
      .select("body, sender_type, direction")
      .eq("conversation_id", convA)
      .eq("direction", "out");
    const confirmation = msgs!.find((m) =>
      m.body?.includes(`/g/${r!.guest_token}`),
    );
    expect(confirmation?.body).toContain("https://app.test/g/");
    expect(confirmation?.sender_type).toBe("system");
  });

  it("webhook repetido o pago repetido no duplica nada", async () => {
    const orderId = `ORDTST${id.toUpperCase()}A1`;
    const body = {
      ...fixture("notification-order-processed"),
      id: `${id}-a1`,
      data: { id: orderId },
    };
    const again = await postWebhook(body, orderId, "");
    expect(await again.json()).toMatchObject({ duplicate: true });
    // Otra notificación (otro id) de la misma orden: el pago ya está, no hace nada nuevo.
    const otherId = `${id}-a1-bis`;
    webhookIds.push(`notif:${otherId}`);
    const res = await postWebhook({ ...body, id: otherId }, orderId, "");
    expect(res.status).toBe(200);
    const { data: q } = await db
      .from("quotes")
      .select("id")
      .eq("mp_order_id", orderId)
      .single();
    const { count: reservations } = await db
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .eq("quote_id", q!.id);
    const { count: payments } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("quote_id", q!.id);
    const { count: confirmations } = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", convA)
      .like("body", "%quedó confirmada%");
    expect([reservations, payments, confirmations]).toEqual([1, 1, 1]);
  });

  it("orden pendiente: no registra pago", async () => {
    const orderId = `ORDTST${id.toUpperCase()}P1`;
    const quote = await newQuote({
      org: orgA,
      prop: propA,
      unitType: typeA,
      checkIn: "2031-05-01",
      checkOut: "2031-05-03",
      orderId,
    });
    orders.set(orderId, {
      ...fixture("order-action-required"),
      id: orderId,
      external_reference: quote,
    });
    const out = await processMercadoPagoNotification(
      db,
      {
        query: { data_id: orderId, type: "order" },
        request_id: null,
        body: {},
      },
      { notices: recordingNotices().notices },
    );
    expect(out).toMatchObject({
      status: "pending",
      orderStatus: "action_required",
    });
    const { count } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("quote_id", quote);
    expect(count).toBe(0);
  });

  it("pago sin lugar: no confirma, registra el pago, alerta urgente, tarea y mensaje cuidado", async () => {
    const orderId = `ORDTST${id.toUpperCase()}N1`;
    // Mismas noches que la reserva ya confirmada, y A1 es la única unidad.
    const quote = await newQuote({
      org: orgA,
      prop: propA,
      unitType: typeA,
      checkIn: "2031-03-11",
      checkOut: "2031-03-13",
      orderId,
      guestId: guestA,
      opportunityId: oppA,
    });
    orders.set(orderId, processedOrder(orderId, quote, `PAYTST${id}N1`));
    const rec = recordingNotices();
    const out = await processMercadoPagoNotification(
      db,
      {
        query: { data_id: orderId, type: "order" },
        request_id: null,
        body: {},
      },
      { notices: rec.notices },
    );
    expect(out).toMatchObject({ status: "no_room", error: "sin_lugar" });
    const { count: res } = await db
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .eq("quote_id", quote);
    expect(res).toBe(0);
    const { data: pay } = await db
      .from("payments")
      .select("id, reservation_id, folio_id")
      .eq("quote_id", quote)
      .single();
    expect(pay!.reservation_id).toBeNull();
    expect(pay!.folio_id).not.toBeNull();
    const { data: task } = await db
      .from("tasks")
      .select("type, priority, origin")
      .eq("source_ref", `payment:${pay!.id}`)
      .single();
    expect(task).toEqual({
      type: "overbooking",
      priority: "urgent",
      origin: "system",
    });
    const { count: alerts } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgA)
      .eq("name", "overbooking_alert");
    expect(alerts).toBe(1);
    expect(rec.manager).toEqual([
      expect.objectContaining({ kind: "overbooking" }),
    ]);
    expect(rec.manager[0]!.text).toMatch(/URGENTE/);
    expect(rec.guest).toHaveLength(1);
    expect(rec.guest[0]).toMatch(/alguien del equipo/);
    expect(rec.guest[0]).not.toMatch(/confirmada|\/g\//);
    const { count: conv } = await db
      .from("outbox")
      .select("id", { count: "exact", head: true })
      .like("dedup_key", `%:deposit_paid:${quote}`);
    expect(conv).toBe(0);

    // Repetir la notificación no crea otra tarea ni otro aviso.
    const again = await processMercadoPagoNotification(
      db,
      {
        query: { data_id: orderId, type: "order" },
        request_id: null,
        body: {},
      },
      { notices: rec.notices },
    );
    expect(again.status).toBe("duplicate");
    expect(rec.guest).toHaveLength(1);
  });
});

describe("transferencia y pago de prueba", () => {
  it("transferencia confirmada por una persona: confirma y no se registra dos veces", async () => {
    const quote = await newQuote({
      org: orgA,
      prop: propA,
      unitType: typeA,
      checkIn: "2031-07-01",
      checkOut: "2031-07-04",
      guestId: guestA,
    });
    const rec = recordingNotices();
    const input = {
      quoteId: quote,
      orgId: orgA,
      amountCents: 40_000_00,
      userId: "00000000-0000-4000-8000-000000000001",
      userLabel: "recepcion@hotel.test",
      appBaseUrl: "https://app.test",
    };
    const out = await confirmTransfer(db, input, rec.notices);
    expect(out.status).toBe("confirmed");
    const { data: pay } = await db
      .from("payments")
      .select("provider, amount_cents, method_detail, reservation_id")
      .eq("quote_id", quote)
      .single();
    expect(pay).toMatchObject({
      provider: "transfer",
      amount_cents: 40_000_00,
    });
    expect(pay!.method_detail).toContain("recepcion@hotel.test");
    const { data: r } = await db
      .from("reservations")
      .select("status, channel, paid_cents")
      .eq("id", pay!.reservation_id!)
      .single();
    // Sin conversación: canal web directo.
    expect(r).toEqual({
      status: "confirmed",
      channel: "direct_web",
      paid_cents: 40_000_00,
    });
    expect(rec.guest).toHaveLength(0);
    expect(rec.manager).toEqual([expect.objectContaining({ kind: "deposit" })]);
    const { count: conv } = await db
      .from("outbox")
      .select("id", { count: "exact", head: true })
      .like("dedup_key", `%:deposit_paid:${quote}`);
    expect(conv).toBe(4);

    expect((await confirmTransfer(db, input, rec.notices)).status).toBe(
      "duplicate",
    );
  });

  it("pago de prueba de la página simulada: mismo flujo, evento HIPÓTESIS y conversiones marcadas como prueba", async () => {
    process.env.MP_MODE = "mock";
    try {
      const quote = await newQuote({
        org: orgA,
        prop: propA,
        unitType: typeA,
        checkIn: "2031-09-01",
        checkOut: "2031-09-03",
        guestId: guestA,
        opportunityId: oppA,
      });
      const { simulateDepositAction } =
        await import("@/app/r/pago/[quoteId]/actions");
      const form = new FormData();
      form.set("quoteId", quote);
      const link = (minutes: number) =>
        db
          .from("quotes")
          .update({
            payment_link: "https://x.test/r/pago/1",
            payment_link_expires_at: new Date(
              Date.now() + minutes * 60_000,
            ).toISOString(),
          })
          .eq("id", quote)
          .throwOnError();
      // V-36: con el link vencido no se puede pagar.
      await link(-1);
      await simulateDepositAction(form);
      const { count } = await db
        .from("reservations")
        .select("id", { count: "exact", head: true })
        .eq("quote_id", quote);
      expect(count).toBe(0);
      await link(15);
      await simulateDepositAction(form);
      const { data: r } = await db
        .from("reservations")
        .select("status")
        .eq("quote_id", quote)
        .single();
      expect(r!.status).toBe("confirmed");
      const { data: ev } = await db
        .from("events")
        .select("confidence")
        .eq("org_id", orgA)
        .eq("name", "deposit_paid")
        .eq("dedup_key", `deposit:${quote}`)
        .single();
      expect(ev!.confidence).toBe("hypothesis");
      const { data: sent } = await db
        .from("outbox")
        .select("payload")
        .like("dedup_key", `%:deposit_paid:${quote}`);
      expect(sent).toHaveLength(4);
      for (const o of sent!) expect(o.payload).toMatchObject({ test: true });
    } finally {
      process.env.MP_MODE = "test";
    }
  });
});

describe("aislamiento entre alojamientos", () => {
  it("una orden cuyo external_reference apunta a otro hotel no toca nada", async () => {
    const quoteB = await newQuote({
      org: orgB,
      prop: propB,
      unitType: typeB,
      checkIn: "2031-10-01",
      checkOut: "2031-10-03",
    });
    const orderId = `ORDTST${id.toUpperCase()}X1`;
    // La orden está asociada a una cotización de A, pero MP dice que es de la cotización de B.
    await newQuote({
      org: orgA,
      prop: propA,
      unitType: typeA,
      checkIn: "2031-10-01",
      checkOut: "2031-10-03",
      orderId,
    });
    orders.set(orderId, processedOrder(orderId, quoteB, `PAYTST${id}X1`));
    const out = await processMercadoPagoNotification(
      db,
      {
        query: { data_id: orderId, type: "order" },
        request_id: null,
        body: {},
      },
      { notices: recordingNotices().notices },
    );
    expect(out).toMatchObject({ status: "ignored" });
    const { count: payB } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgB);
    const { count: resB } = await db
      .from("reservations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgB);
    expect([payB, resB]).toEqual([0, 0]);
  });

  it("no se puede confirmar ni liquidar una cotización de otro hotel", async () => {
    const quoteB = await newQuote({
      org: orgB,
      prop: propB,
      unitType: typeB,
      checkIn: "2031-11-01",
      checkOut: "2031-11-03",
    });
    const rec = recordingNotices();
    const t = await confirmTransfer(
      db,
      {
        quoteId: quoteB,
        orgId: orgA,
        amountCents: 100,
        userId: "00000000-0000-4000-8000-000000000001",
        appBaseUrl: "https://app.test",
      },
      rec.notices,
    );
    expect(t).toEqual({ status: "rejected", reason: "quote_not_found" });
    const s = await settleDeposit(
      db,
      {
        quoteId: quoteB,
        provider: "mercadopago",
        providerPaymentId: `PAYTST${id}X2`,
        amountCents: 100,
        currency: "ARS",
        simulated: false,
        expectedOrgId: orgA,
        appBaseUrl: "https://app.test",
      },
      rec.notices,
    );
    expect(s).toEqual({ status: "rejected", reason: "other_tenant" });
    // El mismo id de pago no se puede reusar para otra cotización.
    const quoteA = await newQuote({
      org: orgA,
      prop: propA,
      unitType: typeA,
      checkIn: "2031-12-01",
      checkOut: "2031-12-03",
    });
    const reuse = await settleDeposit(
      db,
      {
        quoteId: quoteA,
        provider: "mercadopago",
        providerPaymentId: `PAYTST${id}A1`,
        amountCents: 100,
        currency: "ARS",
        simulated: false,
        appBaseUrl: "https://app.test",
      },
      rec.notices,
    );
    expect(reuse).toEqual({ status: "rejected", reason: "payment_reused" });
    const { count } = await db
      .from("payments")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgB);
    expect(count).toBe(0);
    expect(rec.guest.length + rec.manager.length).toBe(0);
  });
});
