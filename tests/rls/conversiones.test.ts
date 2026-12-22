// Conversiones contra la base: se encolan una sola vez y sin datos personales, salen cifradas a la
// cuenta del hotel, la demo no toca cuentas reales, los reintentos terminan con aviso, dos procesos
// no mandan lo mismo y un hotel no ve las de otro.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  dispatchConversions,
  requeueConversion,
  type DeadConversion,
} from "@/domain/conversions/dispatch";
import {
  enqueueConversions,
  type ConversionInput,
} from "@/domain/conversions/enqueue";
import { conversionPorts } from "@/integrations/conversions";
import { hashForPlatform } from "@/domain/identity/normalize";
import {
  adminClient,
  anonClient,
  createTestUser,
  deleteTestUsers,
  type TestUser,
} from "../helpers/supabase";
import {
  createWebHotel,
  createWebQuote,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";

const db = adminClient();
let a: WebHotel;
let b: WebHotel;
let ownerB: TestUser;
let quote: string;
let guest: string;
// Arranca en un número propio de cada corrida: dos tandas a la vez no se pisan.
let n = Date.now();

type Sent = { host: string; body: string };
function net(answer: (host: string) => [number, unknown]) {
  const sent: Sent[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    const host = new URL(url).host;
    sent.push({ host, body: String(init?.body) });
    const [status, body] = answer(host);
    return new Response(JSON.stringify(body), { status });
  };
  return { sent, ports: conversionPorts(db, { fetch }) };
}
const accept = (host: string): [number, unknown] => [
  200,
  host.includes("tiktok")
    ? { code: 0 }
    : host.includes("google-analytics")
      ? { validationMessages: [] }
      : { events_received: 1 },
];
const rows = async (source: string) => {
  const { data, error } = await db
    .from("outbox")
    .select("*")
    .eq("property_id", a.propertyId)
    .like("dedup_key", `%:${source}`)
    .order("kind");
  if (error) throw error;
  return data;
};
const enqueue = (sourceId: string, patch: Partial<ConversionInput> = {}) =>
  enqueueConversions(db, {
    event: "deposit_paid",
    orgId: a.orgId,
    propertyId: a.propertyId,
    sourceId,
    quoteId: quote,
    guestId: guest,
    valueCents: 200_000_00,
    ...patch,
  });
const real = (demo: boolean) =>
  db.from("properties").update({ is_demo: demo }).eq("id", a.propertyId);

beforeAll(async () => {
  for (const v of [
    "META_CAPI_MODE",
    "GOOGLE_ADS_MODE",
    "TIKTOK_EVENTS_MODE",
    "GA4_MODE",
  ])
    vi.stubEnv(v, "live");
  for (const v of [
    "META_PIXEL_ID",
    "META_CAPI_TOKEN",
    "META_CAPI_TEST_EVENT_CODE",
    "META_SYSTEM_USER_TOKEN",
  ])
    vi.stubEnv(v, "");
  [a, b] = await Promise.all([createWebHotel(db), createWebHotel(db)]);
  ownerB = await createTestUser(db, "conv-owner");
  const { error } = await db
    .from("memberships")
    .insert({ user_id: ownerB.id, org_id: b.orgId, role: "owner" });
  if (error) throw error;
  quote = await createWebQuote(db, a);
  const { data } = await db
    .from("quotes")
    .select("guest_id")
    .eq("id", quote)
    .single();
  guest = data!.guest_id!;
  await db
    .from("quotes")
    .update({
      attribution: {
        click_ids: { fbc: "fb.1.1.x", ttclid: "T1", ga: "1.2" },
        page_url: "https://hotel.com/datos?fbclid=x",
        user_agent: "Navegador",
        ip: "1.2.3.4",
      },
    })
    .eq("id", quote);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUsers(db, [ownerB]);
  await deleteWebHotel(db, a);
  await deleteWebHotel(db, b);
});
beforeEach(() => void n++);

describe("demo", () => {
  it("la reserva web encola una por plataforma, una sola vez y sin datos personales", async () => {
    const before = await rows(quote);
    expect(before.map((r) => r.dedup_key).sort()).toEqual([
      `ga4:booking_started:${quote}`,
      `meta:booking_started:${quote}`,
      `tiktok:booking_started:${quote}`,
    ]);
    await enqueue(quote, { event: "booking_started" });
    expect(await rows(quote)).toHaveLength(3);
    expect(JSON.stringify(before.map((r) => r.payload))).not.toMatch(
      /@|\+54|Ana/,
    );
  });
  it("sale simulada: no se llama a ninguna plataforma", async () => {
    const { sent, ports } = net(accept);
    const t = await dispatchConversions(db, ports, {
      propertyId: a.propertyId,
    });
    expect(t).toMatchObject({ taken: 3, sent: 3 });
    expect(sent).toHaveLength(0);
    expect((await rows(quote)).every((r) => r.simulated && r.sent_at)).toBe(
      true,
    );
  });
  it("con el píxel de prueba de Full House cargado, llega a Probar eventos", async () => {
    vi.stubEnv("META_PIXEL_ID", "999999");
    vi.stubEnv("META_CAPI_TOKEN", "t");
    vi.stubEnv("META_CAPI_TEST_EVENT_CODE", "TEST9");
    await enqueue(`prueba-${n}`);
    const { sent, ports } = net(accept);
    await dispatchConversions(db, ports, { propertyId: a.propertyId });
    expect(sent.map((s) => s.host)).toEqual(["graph.facebook.com"]);
    expect(JSON.parse(sent[0]!.body)).toMatchObject({
      test_event_code: "TEST9",
      data: [{ event_name: "Purchase", custom_data: { value: 200_000 } }],
    });
    for (const v of [
      "META_PIXEL_ID",
      "META_CAPI_TOKEN",
      "META_CAPI_TEST_EVENT_CODE",
    ])
      vi.stubEnv(v, "");
  });
});

describe("alojamiento real", () => {
  beforeAll(async () => void (await real(false)));
  afterAll(async () => void (await real(true)));

  it("sin cuentas conectadas no se envía y dice qué falta", async () => {
    await enqueue(`sin-cuenta-${n}`);
    const { sent, ports } = net(accept);
    await dispatchConversions(db, ports, { propertyId: a.propertyId });
    expect(sent).toHaveLength(0);
    const r = await rows(`sin-cuenta-${n}`);
    expect(r.every((x) => x.status === "skipped")).toBe(true);
    expect(r.map((x) => x.last_error).sort()).toEqual([
      "Falta conectar GA4",
      "Falta conectar Google Ads",
      "Falta conectar Meta",
      "Falta conectar TikTok",
    ]);
  });

  it("con cuentas: sale cifrada a cada una, y el pago de prueba no", async () => {
    const { data: p } = await db
      .from("properties")
      .select("settings")
      .eq("id", a.propertyId)
      .single();
    const s = p!.settings as { booking_engine: object };
    await db
      .from("properties")
      .update({
        settings: {
          ...s,
          booking_engine: {
            ...s.booking_engine,
            meta_pixel_id: "123456",
            tiktok_pixel_code: "ABCDEFGHIJ1234",
            ga4_measurement_id: "G-PRUEBA1",
          },
        },
      })
      .eq("id", a.propertyId);
    const { data: secret } = await db.rpc("store_secret", {
      p_secret: "clave-de-prueba",
      p_name: "prueba:conversiones",
    });
    const { error } = await db.from("integrations").insert(
      (["meta_ads", "tiktok_ads", "ga4"] as const).map((provider) => ({
        org_id: a.orgId,
        property_id: a.propertyId,
        provider,
        secret_id: secret,
        status: "active",
      })),
    );
    expect(error).toBeNull();

    await enqueue(`simulado-${n}`, { simulated: true });
    await enqueue(`real-${n}`);
    const { sent, ports } = net(accept);
    await dispatchConversions(db, ports, { propertyId: a.propertyId });
    expect(sent.map((x) => x.host).sort()).toEqual([
      "business-api.tiktok.com",
      "graph.facebook.com",
      "www.google-analytics.com",
      "www.google-analytics.com",
    ]);
    const all = sent.map((x) => x.body).join();
    expect(all).not.toMatch(/example\.com|5515551234|Ana\b/);
    expect(all).toContain(
      hashForPlatform("meta", "email", `ana-${a.run}@example.com`)[0],
    );
    expect(
      (await rows(`real-${n}`)).filter(
        (r) => r.status === "sent" && !r.simulated,
      ),
    ).toHaveLength(3);
    expect((await rows(`simulado-${n}`)).every((r) => r.simulated)).toBe(true);
  });

  it("quien pidió la baja: no viajan ni su email ni su teléfono", async () => {
    const { data: s } = await db
      .from("suppressions")
      .insert({
        org_id: a.orgId,
        guest_id: guest,
        channel: "email",
        reason: "unsubscribe",
      })
      .select("id")
      .single();
    await enqueue(`baja-${n}`);
    const { sent, ports } = net(accept);
    await dispatchConversions(db, ports, { propertyId: a.propertyId });
    await db.from("suppressions").delete().eq("id", s!.id);
    const meta = JSON.parse(
      sent.find((x) => x.host === "graph.facebook.com")!.body,
    ) as { data: { user_data: object }[] };
    expect(Object.keys(meta.data[0]!.user_data).sort()).toEqual([
      "client_ip_address",
      "client_user_agent",
      "fbc",
    ]);
  });

  it("si la plataforma se cae reintenta 8 veces, avisa una vez y se puede reenviar", async () => {
    const source = `caida-${n}`;
    await enqueue(source);
    await db
      .from("outbox")
      .delete()
      .eq("property_id", a.propertyId)
      .like("dedup_key", `%:${source}`)
      .neq("kind", "meta_capi_web");
    const { sent, ports } = net(() => [503, {}]);
    const dead: DeadConversion[] = [];
    let now = new Date(Date.now() + 1000);
    for (let i = 1; i <= 8; i++) {
      await dispatchConversions(db, ports, {
        propertyId: a.propertyId,
        now,
        onDead: (d) => void dead.push(d),
      });
      const [r] = await rows(source);
      expect(r).toMatchObject({
        attempts: i,
        status: i < 8 ? "failed" : "dead",
        last_error: "Meta respondió 503",
      });
      // Antes de tiempo no se vuelve a probar.
      if (i === 1)
        expect(
          (
            await dispatchConversions(db, ports, {
              propertyId: a.propertyId,
              now,
            })
          ).taken,
        ).toBe(0);
      now = new Date(Date.parse(r!.next_attempt_at) + 1);
    }
    expect(sent).toHaveLength(8);
    expect(dead).toEqual([
      expect.objectContaining({ platform: "meta", propertyId: a.propertyId }),
    ]);

    const [r] = await rows(source);
    expect(await requeueConversion(db, b.propertyId, r!.id)).toBe(false);
    expect(await requeueConversion(db, a.propertyId, r!.id)).toBe(true);
    await dispatchConversions(db, net(accept).ports, {
      propertyId: a.propertyId,
      now: new Date(Date.now() + 5000),
    });
    expect((await rows(source))[0]).toMatchObject({
      status: "sent",
      attempts: 1,
    });
    expect(await requeueConversion(db, a.propertyId, r!.id)).toBe(false);
  });

  it("dos procesos a la vez no mandan la misma dos veces", async () => {
    await Promise.all([1, 2, 3, 4].map((i) => enqueue(`par-${n}-${i}`)));
    const { sent, ports } = net(accept);
    const now = new Date(Date.now() + 5000);
    await Promise.all(
      [1, 2, 3].map(() =>
        dispatchConversions(db, ports, { propertyId: a.propertyId, now }),
      ),
    );
    expect(sent.filter((x) => x.host === "graph.facebook.com")).toHaveLength(4);
  });
});

describe("aislamiento", () => {
  it("otro hotel no ve las conversiones, la salud ni la cobertura", async () => {
    const c = ownerB.client;
    const since = new Date(0).toISOString();
    const args = { p_property_id: a.propertyId, p_since: since };
    expect(
      (await c.from("outbox").select("id").eq("property_id", a.propertyId))
        .data,
    ).toEqual([]);
    expect((await c.rpc("conversion_health", args)).data).toEqual([]);
    expect((await c.rpc("click_id_coverage", args)).data).toEqual([]);
    expect(
      (await db.rpc("conversion_health", args)).data!.length,
    ).toBeGreaterThan(0);
    expect((await db.rpc("click_id_coverage", args)).data).toEqual([
      { channel: "web", leads: 1, with_click_id: 0 },
    ]);
    // Nadie desde el navegador puede tomar ni cambiar la cola.
    expect((await c.rpc("claim_conversions")).error).not.toBeNull();
    expect(
      (await anonClient().rpc("conversion_health", args)).error,
    ).not.toBeNull();
    const { data: own } = await c
      .from("outbox")
      .update({ status: "sent" })
      .eq("org_id", b.orgId)
      .select("id");
    expect(own ?? []).toEqual([]);
  });
});
