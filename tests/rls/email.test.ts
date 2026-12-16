// Email marketing contra la base: nadie sin permiso recibe nada, la baja y el rebote cortan en el acto,
// un aviso repetido no cuenta dos veces, el clic que termina en reserva queda en su campaña y un hotel
// no ve ni toca lo de otro. Los envíos usan un Resend de mentira: no sale ningún email.
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { loadWebProperty } from "@/domain/booking-engine/property";
import { startWebBooking } from "@/domain/booking-engine/start";
import type { Rule } from "@/domain/email/segments";
import { confirmSignup, createSignup } from "@/domain/email/signup";
import { savePreferences, unsubscribeSend } from "@/domain/email/unsubscribe";
import { settleDeposit } from "@/domain/pms/deposit";
import { depositNotices } from "@/integrations/deposit-notices";
import { runCampaign, type SendEmail } from "@/integrations/email-campaigns";
import {
  clickTarget,
  loadSend,
  registerClick,
  sendHtml,
} from "@/integrations/email-public";
import { processStoredResendEvent } from "@/integrations/resend/webhook";
import { storeWebhookEvent } from "@/integrations/whatsapp/process";
import type { Json } from "@/lib/supabase/database.types";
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

const db = adminClient();
let a: WebHotel;
let b: WebHotel;
let ownerA: TestUser;
let ownerB: TestUser;
// Miércoles a las 15 en Argentina: dentro del horario de envío.
const NOON = new Date("2026-12-16T18:00:00Z");

async function must<T>(p: PromiseLike<{ data: T; error: unknown }>) {
  const { data, error } = await p;
  if (error) throw error;
  return data as NonNullable<T>;
}

let seq = 0;
type GuestOpts = {
  consent?: boolean;
  email?: string | null;
  children?: number;
  month?: number;
  hotel?: WebHotel;
};
/** Huésped que ya se alojó en ese hotel. */
async function guest(o: GuestOpts = {}) {
  const h = o.hotel ?? a;
  const n = ++seq;
  const email = o.email === undefined ? `h${n}-${h.run}@example.com` : o.email;
  const g = await must(
    db
      .from("guests")
      .insert({
        org_id: h.orgId,
        first_name: `Huésped${n}`,
        display_name: `Huésped ${n}`,
        email,
        is_demo: true,
      })
      .select("id")
      .single(),
  );
  const month = String(o.month ?? 1).padStart(2, "0");
  // Estadía vieja, sin unidad asignada: no ocupa inventario.
  await must(
    db
      .from("reservations")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        guest_id: g.id,
        check_in: `2025-${month}-10`,
        check_out: `2025-${month}-12`,
        adults: 2,
        children: o.children ?? 0,
        status: "checked_out",
        unit_type_id: h.typeId,
        channel: "direct_web",
        total_cents: 100_000_00,
        currency: "ARS",
        is_demo: true,
      })
      .select("id"),
  );
  if (o.consent !== false)
    await must(
      db
        .from("consents")
        .insert({
          org_id: h.orgId,
          guest_id: g.id,
          kind: "marketing_email",
          granted: true,
          source: "test",
        })
        .select("id"),
    );
  return g.id;
}

async function campaign(rules: Rule[], h = a, topic = "offers") {
  const s = await must(
    db
      .from("segments")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        name: `S${++seq}`,
        definition: { reglas: rules } as unknown as NonNullable<Json>,
      })
      .select("id")
      .single(),
  );
  const c = await must(
    db
      .from("email_campaigns")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        name: `C${seq}`,
        subject: "Marzo en las sierras",
        topic,
        segment_id: s.id,
        status: "scheduled",
        scheduled_at: "2026-12-01T00:00:00Z",
        content: {
          blocks: [
            {
              type: "text",
              text: "Hola {{nombre}}, marzo está ideal para volver.",
            },
            { type: "button", label: "Ver fechas", url: "" },
          ],
        },
      })
      .select("id")
      .single(),
  );
  return c.id;
}
const sends = (campaignId: string) =>
  must(
    db
      .from("email_sends")
      .select("*")
      .eq("campaign_id", campaignId)
      .order("created_at"),
  );
const only = async (guestId: string) => {
  // Segmento de una sola persona: su ciudad.
  const city = `Ciudad ${guestId.slice(0, 8)}`;
  await must(db.from("guests").update({ city }).eq("id", guestId).select("id"));
  return [{ campo: "city", valor: city }] as Rule[];
};
const isDemo = (h: WebHotel, v: boolean) =>
  must(
    db
      .from("properties")
      .update({ is_demo: v })
      .eq("id", h.propertyId)
      .select("id"),
  );
const reason = async (guestId: string) =>
  (await db.rpc("email_block_reason", { p_guest_id: guestId })).data;

/** Como si el dominio estuviera verificado y Resend activado, con un Resend de mentira. */
function live() {
  vi.stubEnv("RESEND_MODE", "live");
  vi.stubEnv("RESEND_API_KEY", "re_prueba");
  const calls: Parameters<SendEmail>[0][] = [];
  const send: SendEmail = async (e) => {
    calls.push(e);
    return { status: "sent", id: `em_${e.idempotencyKey}` };
  };
  return { calls, send };
}
async function report(
  type: string,
  sendId: string,
  extra: object = {},
  id = `${type}:${sendId}:${a.run}`,
) {
  const s = await storeWebhookEvent(db, "resend", id, {
    type,
    created_at: new Date().toISOString(),
    data: {
      email_id: `em_send:${sendId}`,
      tags: { send_id: sendId },
      ...extra,
    },
  } as unknown as NonNullable<Json>);
  return s.duplicate ? "duplicate" : processStoredResendEvent(db, s.id);
}

beforeAll(async () => {
  a = await createWebHotel(db);
  b = await createWebHotel(db);
  ownerA = await createTestUser(db, "email-a");
  ownerB = await createTestUser(db, "email-b");
  await must(
    db
      .from("memberships")
      .insert([
        { user_id: ownerA.id, org_id: a.orgId, role: "owner" as const },
        { user_id: ownerB.id, org_id: b.orgId, role: "owner" as const },
      ])
      .select("id"),
  );
  await must(
    db
      .from("email_domains")
      .insert({
        org_id: a.orgId,
        property_id: a.propertyId,
        domain: `mail-${a.run}.example.test`,
        status: "verified",
        from_name: "Cabañas",
        from_email: `hola@mail-${a.run}.example.test`,
      })
      .select("id"),
  );
}, 120_000);
afterEach(async () => {
  vi.unstubAllEnvs();
  await isDemo(a, true);
});
afterAll(async () => {
  await db
    .from("webhook_events")
    .delete()
    .eq("provider", "resend")
    .like("external_id", `%:${a.run}`);
  await deleteTestUsers(db, [ownerA, ownerB]);
  await deleteWebHotel(db, a);
  await deleteWebHotel(db, b);
}, 60_000);

describe("segmentos", () => {
  it("grupo y época se miran en la misma estadía", async () => {
    const couple = await guest({ month: 1 });
    const family = await guest({ month: 1, children: 2 });
    const winter = await guest({ month: 7 });
    const other = await guest({ month: 1, hotel: b });
    const ids = async (rules: Rule[]) =>
      (
        await must(
          db.rpc("segment_guests", {
            p_property_id: a.propertyId,
            p_rules: rules as unknown as NonNullable<Json>,
          }),
        )
      ).map((r) => r.guest_id);
    const summerCouples = await ids([
      { campo: "party", valor: "couple" },
      { campo: "season", valor: "summer" },
    ]);
    expect(summerCouples).toContain(couple);
    for (const no of [family, winter, other])
      expect(summerCouples).not.toContain(no);
    expect(await ids([{ campo: "party", valor: "family" }])).toEqual([family]);
    expect(
      await ids([{ campo: "inventado", valor: "x" } as unknown as Rule]),
    ).toEqual([]);
  });
});

describe("a quién le llega", () => {
  it("sin consentimiento, dado de baja o sin email no entra en la campaña", async () => {
    const yes = await guest({ month: 4 });
    await guest({ month: 4, consent: false });
    await guest({ month: 4, email: null });
    const out = await guest({ month: 4 });
    await must(
      db
        .from("suppressions")
        .insert({
          org_id: a.orgId,
          guest_id: out,
          channel: "email",
          reason: "unsubscribe",
        })
        .select("id"),
    );
    // Otra ficha con la misma casilla que se dio de baja: tampoco.
    const { email } = await must(
      db.from("guests").select("email").eq("id", out).single(),
    );
    await guest({ month: 4, email: email!.toUpperCase() });
    const id = await campaign([{ campo: "season", valor: "autumn" }]);
    expect(await runCampaign(db, id, { now: NOON })).toMatchObject({
      state: "done",
      sent: 1,
    });
    expect((await sends(id)).map((s) => s.guest_id)).toEqual([yes]);
    const c = await must(
      db
        .from("email_campaigns")
        .select("audience_size, status")
        .eq("id", id)
        .single(),
    );
    expect(c).toEqual({ audience_size: 5, status: "sent" });
  });

  it("en la demo no sale nada, aunque Resend esté activado", async () => {
    const { calls, send } = live();
    const g = await guest();
    const id = await campaign(await only(g));
    await runCampaign(db, id, { now: NOON, send });
    expect(calls).toHaveLength(0);
    expect((await sends(id))[0]).toMatchObject({
      status: "simulated",
      provider_id: null,
    });
  });

  it("sin dominio verificado no sale y la campaña queda esperando", async () => {
    await isDemo(b, false);
    const { calls, send } = live();
    const g = await guest({ hotel: b });
    const id = await campaign(await only(g), b);
    expect(await runCampaign(db, id, { now: NOON, send })).toMatchObject({
      state: "blocked",
      why: expect.stringContaining("dominio"),
    });
    expect(calls).toHaveLength(0);
    expect(await sends(id)).toHaveLength(0);
    await isDemo(b, true);
  });

  it("manda una sola vez, con los encabezados de baja, y la siguiente espera una semana", async () => {
    await isDemo(a, false);
    const { calls, send } = live();
    const g = await guest();
    const rules = await only(g);
    const first = await campaign(rules);
    expect(await runCampaign(db, first, { now: NOON, send })).toMatchObject({
      state: "done",
      sent: 1,
    });
    expect(await runCampaign(db, first, { now: NOON, send })).toMatchObject({
      state: "not_due",
    });
    expect(calls).toHaveLength(1);
    const [s] = await sends(first);
    expect(calls[0]!.headers).toEqual({
      "List-Unsubscribe": expect.stringContaining(`/api/email/baja/${s!.id}`),
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(calls[0]).toMatchObject({
      from: `"Cabañas" <hola@mail-${a.run}.example.test>`,
      idempotencyKey: `send:${s!.id}`,
    });
    const second = await campaign(rules);
    await runCampaign(db, second, { now: NOON, send });
    expect(calls).toHaveLength(1);
    expect((await sends(second))[0]).toMatchObject({
      status: "rejected",
      reason: "weekly_cap",
    });
  });

  it("de noche espera hasta la mañana", async () => {
    await isDemo(a, false);
    const { calls, send } = live();
    const id = await campaign(await only(await guest()));
    const r = await runCampaign(db, id, {
      now: new Date("2026-12-17T02:00:00Z"),
      send,
    });
    expect(r).toMatchObject({
      state: "sending",
      pending: 1,
      nextAt: "2026-12-17T13:00:00.000Z",
    });
    expect(calls).toHaveLength(0);
  });

  it("una falla pasajera se reintenta y una definitiva no cuenta para los topes", async () => {
    await isDemo(a, false);
    live();
    const g = await guest();
    const rules = await only(g);
    const id = await campaign(rules);
    await runCampaign(db, id, {
      now: NOON,
      send: async () => ({ status: "failed", error: "lento", retry: true }),
    });
    expect((await sends(id))[0]).toMatchObject({
      status: "queued",
      attempts: 1,
    });
    const bad = await guest();
    const id2 = await campaign(await only(bad));
    await runCampaign(db, id2, {
      now: NOON,
      send: async () => ({ status: "failed", error: "mal", retry: false }),
    });
    expect((await sends(id2))[0]).toMatchObject({ status: "failed" });
    const log = await must(
      db.from("contact_log").select("decision").eq("guest_id", bad),
    );
    expect(log).toEqual([{ decision: "cancelled" }]);
  });

  it("respeta los temas que la persona no quiere", async () => {
    const g = await guest();
    await savePreferences(
      db,
      { org_id: a.orgId, guest_id: g },
      { monthly: false, mutedTopics: ["events"] },
    );
    const id = await campaign(await only(g), a, "events");
    await runCampaign(db, id, { now: NOON });
    expect((await sends(id))[0]).toMatchObject({
      status: "rejected",
      reason: "topic_muted",
    });
  });
});

describe("baja, rebote y queja", () => {
  it("la baja corta en el acto, también lo que ya estaba en cola", async () => {
    const g = await guest();
    const rules = await only(g);
    const first = await campaign(rules);
    await runCampaign(db, first, { now: NOON });
    const [s] = await sends(first);
    // Queda en cola en otra campaña que ya empezó.
    const second = await campaign(rules);
    expect(
      (await db.rpc("start_email_campaign", { p_campaign_id: second })).data,
    ).toBe(1);
    await unsubscribeSend(db, s!, "one_click");
    await unsubscribeSend(db, s!, "one_click");
    expect((await sends(second))[0]).toMatchObject({
      status: "cancelled",
      reason: "suppressed",
    });
    expect(await reason(g)).toBe("suppressed");
    const third = await campaign(rules);
    await runCampaign(db, third, { now: NOON });
    expect(await sends(third)).toHaveLength(0);
    expect(
      await must(db.from("suppressions").select("reason").eq("guest_id", g)),
    ).toEqual([{ reason: "unsubscribe" }]);
    expect(
      await must(
        db
          .from("email_events")
          .select("id")
          .eq("send_id", s!.id)
          .eq("kind", "unsubscribed"),
      ),
    ).toHaveLength(1);
  });

  it("aunque alguien lo vuelva a poner en cola, la base no lo entrega", async () => {
    const g = await guest();
    const id = await campaign(await only(g));
    await db.rpc("start_email_campaign", { p_campaign_id: id });
    await must(
      db
        .from("suppressions")
        .insert({
          org_id: a.orgId,
          guest_id: g,
          channel: "all",
          reason: "manual",
        })
        .select("id"),
    );
    expect(
      (await db.rpc("claim_email_sends", { p_campaign_id: id, p_limit: 10 }))
        .data,
    ).toEqual([]);
    expect((await sends(id))[0]).toMatchObject({
      status: "cancelled",
      reason: "suppressed",
    });
  });

  it("los avisos de Resend se anotan una vez: rebote y queja bloquean, la casilla llena no", async () => {
    const send = async () => {
      const g = await guest();
      const id = await campaign(await only(g));
      await runCampaign(db, id, { now: NOON });
      return { g, s: (await sends(id))[0]! };
    };
    const full = await send();
    expect(await report("email.delivered", full.s.id)).toBe("ok");
    expect(await report("email.delivered", full.s.id)).toBe("duplicate");
    expect(await report("email.opened", full.s.id, {}, `abre1:${a.run}`)).toBe(
      "ok",
    );
    expect(await report("email.opened", full.s.id, {}, `abre2:${a.run}`)).toBe(
      "ok",
    );
    expect(
      await report("email.bounced", full.s.id, {
        bounce: { type: "Temporary" },
      }),
    ).toContain("pasajero");
    expect(await reason(full.g)).toBeNull();
    const row = await must(
      db
        .from("email_sends")
        .select("delivered_at, opened_at, bounced_at")
        .eq("id", full.s.id)
        .single(),
    );
    expect(row.delivered_at && row.opened_at).toBeTruthy();
    expect(row.bounced_at).toBeNull();

    const bounced = await send();
    await report("email.bounced", bounced.s.id, {
      bounce: { type: "Permanent" },
    });
    expect(await reason(bounced.g)).toBe("suppressed");
    const spam = await send();
    await report("email.complained", spam.s.id);
    expect(await reason(spam.g)).toBe("suppressed");
    expect(
      await report("email.opened", crypto.randomUUID(), {}, `ajeno:${a.run}`),
    ).toContain("Ignorado");
  });
});

describe("reservas que trajo", () => {
  it("un clic que termina en reserva queda en esa campaña", async () => {
    const g = await guest();
    const id = await campaign(await only(g));
    await runCampaign(db, id, { now: NOON });
    const [s] = await sends(id);
    const loaded = (await loadSend(db, s!.id))!;
    expect(await sendHtml(loaded)).toContain(`/e/${s!.id}`);
    expect(clickTarget(loaded, 0)).toBeNull();
    const url = clickTarget(loaded, 1)!;
    expect(url).toContain(`utm_content=${s!.id}`);
    await registerClick(db, loaded, 1, url);
    expect(await loadSend(db, "no-es-un-id")).toBeNull();

    const r = await startWebBooking(db, {
      property: (await loadWebProperty(db, a.slug))!,
      lang: "es",
      stay: {
        checkIn: a.day(20),
        checkOut: a.day(22),
        adults: 2,
        children: 0,
        childrenAges: [],
      },
      unitTypeId: a.typeId,
      ratePlanId: a.planId,
      extras: [],
      // Reserva con otra casilla: lo une el link.
      guest: {
        firstName: "Otra",
        lastName: "Casilla",
        email: `otra-${a.run}@example.com`,
        phone: "+5493515559876",
      },
      consents: { email: false, whatsapp: false },
      attribution: { utm: Object.fromEntries(new URL(url).searchParams) },
    });
    if (!r.ok) throw new Error(r.error);
    const q = await must(
      db
        .from("quotes")
        .select("deposit_cents, total_cents")
        .eq("id", r.quoteId)
        .single(),
    );
    const stats = async () =>
      (
        await must(
          db.rpc("email_campaign_stats", { p_property_id: a.propertyId }),
        )
      ).find((x) => x.campaign_id === id)!;
    expect(await stats()).toMatchObject({ clicked: 1, bookings: 0 });
    const paid = await settleDeposit(
      db,
      {
        quoteId: r.quoteId,
        provider: "mercadopago",
        providerPaymentId: `mock-${r.quoteId}`,
        amountCents: Number(q.deposit_cents),
        currency: "ARS",
        simulated: true,
        appBaseUrl: "https://app.test",
      },
      depositNotices(db),
    );
    expect(paid).toMatchObject({ status: "confirmed" });
    const s1 = await stats();
    expect(s1).toMatchObject({
      simulated: 1,
      bookings: 1,
      verified_bookings: 0,
      real_bookings: 0,
    });
    expect(Number(s1.revenue_ars_cents)).toBe(Number(q.total_cents));
    // Con un pago real pasa a VERIFICADO.
    await must(
      db
        .from("payments")
        .update({ provider_payment_id: `pago-${a.run}` })
        .eq("provider_payment_id", `mock-${r.quoteId}`)
        .select("id"),
    );
    expect(await stats()).toMatchObject({
      bookings: 1,
      verified_bookings: 1,
      real_bookings: 1,
    });
  });
});

describe("alta desde la web", () => {
  const signup = (email: string) =>
    createSignup(db, {
      orgId: a.orgId,
      propertyId: a.propertyId,
      email,
      firstName: "Ana",
      textShown: "Quiero recibir",
      ip: null,
    });
  it("el permiso vale recién al confirmar, y confirmar levanta una baja propia pero no un rebote", async () => {
    const email = `alta-${a.run}@example.com`;
    const s = (await signup(email.toUpperCase()))!;
    expect(s).toMatchObject({ email, isNew: true });
    expect((await signup(email))!).toMatchObject({ id: s.id, isNew: false });
    expect(
      await must(
        db.from("guests").select("id").eq("org_id", a.orgId).eq("email", email),
      ),
    ).toEqual([]);
    expect(
      await confirmSignup(db, { id: s.id, propertyId: b.propertyId }, true),
    ).toBe("not_found");
    expect(
      await confirmSignup(
        db,
        { id: s.id, propertyId: a.propertyId },
        true,
        true,
      ),
    ).toBe("confirmed");
    expect(
      await confirmSignup(
        db,
        { id: s.id, propertyId: a.propertyId },
        true,
        true,
      ),
    ).toBe("already");
    const g = await must(
      db
        .from("guests")
        .select("id")
        .eq("org_id", a.orgId)
        .eq("email", email)
        .single(),
    );
    expect(await reason(g.id)).toBeNull();
    expect(
      await must(
        db.from("consents").select("granted, text_shown").eq("guest_id", g.id),
      ),
    ).toEqual([{ granted: true, text_shown: "Quiero recibir" }]);

    const add = (r: "unsubscribe" | "bounce") =>
      must(
        db
          .from("suppressions")
          .insert({
            org_id: a.orgId,
            guest_id: g.id,
            channel: "email",
            reason: r,
          })
          .select("id"),
      );
    const again = async (proven: boolean) => {
      const x = (await signup(email))!;
      await confirmSignup(
        db,
        { id: x.id, propertyId: a.propertyId },
        proven,
        true,
      );
      return reason(g.id);
    };
    await add("unsubscribe");
    expect(await again(false)).toBe("suppressed");
    expect(await again(true)).toBeNull();
    await add("bounce");
    expect(await again(true)).toBe("suppressed");
    expect(await signup("no es un email")).toBeNull();
  });
});

describe("cada hotel ve lo suyo", () => {
  it("otro hotel no ve envíos, segmentos ni números, y nadie del hotel los puede tocar a mano", async () => {
    const g = await guest();
    const id = await campaign(await only(g));
    await runCampaign(db, id, { now: NOON });
    const [s] = await sends(id);
    const stats = async (u: TestUser) =>
      (
        (
          await u.client.rpc("email_campaign_stats", {
            p_property_id: a.propertyId,
          })
        ).data ?? []
      ).length;
    expect(await stats(ownerA)).toBeGreaterThan(0);
    expect(await stats(ownerB)).toBe(0);
    const rules = [] as unknown as NonNullable<Json>;
    const seen = await ownerB.client.rpc("segment_summary", {
      p_property_id: a.propertyId,
      p_rules: rules,
    });
    expect(seen.data?.[0]?.total ?? 0).toBe(0);
    for (const t of [
      "email_sends",
      "email_signups",
      "email_preferences",
    ] as const)
      expect(
        (await ownerB.client.from(t).select("org_id").eq("org_id", a.orgId))
          .data,
      ).toEqual([]);

    await ownerA.client
      .from("email_sends")
      .update({ status: "queued" })
      .eq("id", s!.id);
    expect((await sends(id))[0]!.status).toBe("simulated");
    for (const u of [ownerA, ownerB]) {
      expect(
        (
          await u.client.rpc("claim_email_sends", {
            p_campaign_id: id,
            p_limit: 1,
          })
        ).error,
      ).not.toBeNull();
      expect(
        (await u.client.rpc("start_email_campaign", { p_campaign_id: id }))
          .error,
      ).not.toBeNull();
    }
    const spoof = await ownerB.client.from("email_domains").insert({
      org_id: b.orgId,
      property_id: b.propertyId,
      domain: `robado-${b.run}.test`,
      status: "verified",
    });
    expect(spoof.error).not.toBeNull();
  });

  it("desde el panel no se borra una baja, un rebote ni una queja", async () => {
    const g = await guest();
    const rows = await must(
      db
        .from("suppressions")
        .insert(
          (["unsubscribe", "bounce", "complaint", "manual"] as const).map(
            (r) => ({
              org_id: a.orgId,
              guest_id: g,
              channel: "email",
              reason: r,
            }),
          ),
        )
        .select("id"),
    );
    await ownerA.client
      .from("suppressions")
      .delete()
      .in(
        "id",
        rows.map((r) => r.id),
      );
    await ownerA.client
      .from("suppressions")
      .update({ channel: "sms" })
      .in(
        "id",
        rows.map((r) => r.id),
      );
    const left = await must(
      db
        .from("suppressions")
        .select("reason, channel")
        .eq("guest_id", g)
        .order("reason"),
    );
    expect(left.map((r) => r.reason).sort()).toEqual([
      "bounce",
      "complaint",
      "unsubscribe",
    ]);
    expect(left.every((r) => r.channel === "email")).toBe(true);
  });

  it("al unir fichas vale la preferencia más restrictiva", async () => {
    const [x, y] = [await guest(), await guest()];
    await savePreferences(
      db,
      { org_id: a.orgId, guest_id: x },
      { monthly: false, mutedTopics: ["news"] },
    );
    await savePreferences(
      db,
      { org_id: a.orgId, guest_id: y },
      { monthly: true, mutedTopics: ["events"] },
    );
    const { error } = await ownerA.client.rpc("merge_guests", {
      p_primary: x,
      p_secondary: y,
    });
    expect(error).toBeNull();
    const p = await must(
      db
        .from("email_preferences")
        .select("monthly, muted_topics")
        .eq("guest_id", x)
        .single(),
    );
    expect(p.monthly).toBe(true);
    expect([...p.muted_topics].sort()).toEqual(["events", "news"]);
  });
});
