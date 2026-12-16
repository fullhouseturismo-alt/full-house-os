// Pauta contra la base: cada consulta queda unida a su anuncio una sola vez, la seña suma el total de la
// reserva, la bajada guarda y pisa sin duplicar, los públicos respetan el permiso de cada huésped y un
// hotel no ve los números de otro.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  computeAttribution,
  saveSelfReported,
} from "@/domain/attribution/compute";
import { settleDeposit } from "@/domain/pms/deposit";
import { cancelReservation } from "@/domain/pms/inventory";
import { ingestAds } from "@/integrations/ads-ingest";
import { syncAudiences } from "@/integrations/audiences-sync";
import { depositNotices } from "@/integrations/deposit-notices";
import { seedAds, seedLead, type TestAds } from "../helpers/ads";
import {
  adminClient,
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
let ads: TestAds;
let ownerA: TestUser;
let ownerB: TestUser;

const own = (h: WebHotel) => ({ orgId: h.orgId, propertyId: h.propertyId });
const attributions = async () => {
  const { data, error } = await db
    .from("attributions")
    .select("*")
    .eq("property_id", a.propertyId)
    .order("created_at");
  if (error) throw error;
  return data;
};
const leads = async (client = db, h = a) => {
  const { data, error } = await client.rpc("ad_leads", {
    p_property_id: h.propertyId,
    p_from: h.day(-30),
    p_to: h.day(0),
  });
  if (error) throw error;
  return data;
};

beforeAll(async () => {
  a = await createWebHotel(db);
  b = await createWebHotel(db);
  ads = await seedAds(db, a, 10);
  ownerA = await createTestUser(db, "pauta-a");
  ownerB = await createTestUser(db, "pauta-b");
  const { error } = await db.from("memberships").insert([
    { user_id: ownerA.id, org_id: a.orgId, role: "owner" },
    { user_id: ownerB.id, org_id: b.orgId, role: "owner" },
  ]);
  if (error) throw error;
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await deleteTestUsers(db, [ownerA, ownerB]);
  await deleteWebHotel(db, a);
  await deleteWebHotel(db, b);
}, 60_000);

describe("atribución", () => {
  it("une cada consulta a su anuncio, una sola vez aunque corra dos veces", async () => {
    await seedLead(db, a, { adId: ads.ads[0], ago: 3, n: 1 });
    await seedLead(db, a, { adId: ads.ads[0], ago: 3, n: 2, qualified: false });
    await seedLead(db, a, { adId: ads.ads[2], ago: 2, n: 3 });
    const first = await computeAttribution(db, own(a));
    expect(first).toMatchObject({ created: 3, updated: 0 });
    expect(await computeAttribution(db, own(a))).toMatchObject({
      created: 0,
      updated: 0,
    });
    const rows = await attributions();
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.ad_id === ads.ads[2])).toMatchObject({
      model: "ctwa",
      campaign_id: ads.campaign,
      adset_id: ads.sets[1],
      confidence: "verified",
    });
    const l = await leads();
    expect(l.filter((x) => x.qualified)).toHaveLength(2);
    expect(l.filter((x) => x.deposit)).toHaveLength(0);
  });

  it("una seña por la web suma el total de la reserva; de prueba, queda en HIPÓTESIS", async () => {
    const quoteId = await createWebQuote(db, a);
    const { data: q } = await db
      .from("quotes")
      .select("guest_id, opportunity_id, deposit_cents, total_cents")
      .eq("id", quoteId)
      .single();
    const { error } = await db.from("events").insert({
      org_id: a.orgId,
      property_id: a.propertyId,
      guest_id: q!.guest_id,
      name: "page_view",
      dedup_key: `pauta-${a.run}`,
      source: "web",
      occurred_at: new Date().toISOString(),
      utm: {
        utm_source: "facebook",
        utm_medium: "paid",
        utm_content: ads.ads[1],
      },
      click_ids: { fbclid: "fb-1" },
    });
    expect(error).toBeNull();
    const paid = await settleDeposit(
      db,
      {
        quoteId,
        provider: "mercadopago",
        providerPaymentId: `mock-${quoteId}`,
        amountCents: Number(q!.deposit_cents),
        currency: "ARS",
        simulated: true,
        appBaseUrl: "https://app.test",
      },
      depositNotices(db),
    );
    expect(paid.status).toBe("confirmed");
    expect(await computeAttribution(db, own(a))).toMatchObject({ created: 1 });
    const row = (await leads()).find((l) => l.ad_id === ads.ads[1])!;
    expect(row).toMatchObject({
      deposit: true,
      qualified: true,
      origin_confidence: "verified",
      deposit_confidence: "hypothesis",
      adset_id: ads.sets[0],
    });
    expect(Number(row.revenue_ars_cents)).toBe(Number(q!.total_cents));

    // Con un pago real pasa a VERIFICADO, y si la reserva se cancela deja de contar.
    const pay = db
      .from("payments")
      .update({ provider_payment_id: `real-${a.run}` })
      .eq("quote_id", quoteId);
    expect((await pay).error).toBeNull();
    expect(
      (await leads()).find((l) => l.ad_id === ads.ads[1])!.deposit_confidence,
    ).toBe("verified");
    const { data: r } = await db
      .from("reservations")
      .select("id")
      .eq("quote_id", quoteId)
      .single();
    const cancelled = await cancelReservation(db, r!.id, "prueba", {
      source: "panel",
    });
    expect(cancelled.ok).toBe(true);
    expect((await leads()).find((l) => l.ad_id === ads.ads[1])!.deposit).toBe(
      false,
    );
  });

  it("lo que cuenta el huésped no pisa una prueba mejor", async () => {
    const rows = await attributions();
    const proven = rows.find((r) => r.model === "ctwa")!;
    const tell = (opportunityId: string, reservationId: string) =>
      saveSelfReported(db, {
        ...own(a),
        reservationId,
        opportunityId,
        answer: "Instagram",
      });
    const { data: r } = await db
      .from("reservations")
      .select("id")
      .eq("property_id", a.propertyId)
      .limit(1)
      .single();
    expect(await tell(proven.opportunity_id!, r!.id)).toBe("better");
    expect(await attributions()).toHaveLength(rows.length);
  });
});

describe("aislamiento", () => {
  it("el dueño ve su pauta; el de otro hotel, nada", async () => {
    const range = {
      p_account_id: ads.accountId,
      p_from: a.day(-30),
      p_to: a.day(0),
    };
    expect((await leads(ownerA.client)).length).toBeGreaterThan(0);
    const mine = await ownerA.client.rpc("ad_spend", range);
    const campaign = mine.data!.find((r) => r.level === "campaign")!;
    // 3 anuncios × 10 días × $ 1.000.
    expect(Number(campaign.spend_cents)).toBe(30_000_00);
    expect(await leads(ownerB.client)).toEqual([]);
    expect((await ownerB.client.rpc("ad_spend", range)).data).toEqual([]);
  });
  it("los datos de contacto de un público no se leen con la sesión de un usuario", async () => {
    const { error } = await ownerA.client.rpc("audience_guests", {
      p_audience_id: crypto.randomUUID(),
    });
    expect(error?.code).toBe("42501");
  });
});

/** Meta de mentira: una campaña con un anuncio y un día de gasto. */
function fakeMeta(spend: string) {
  const id = `m-${b.run}`;
  return vi.fn(async (url: string, _init?: RequestInit) => {
    const u = new URL(url);
    const level = u.searchParams.get("level");
    const path = u.pathname;
    const name = { id, name: "Uno", effective_status: "ACTIVE" };
    const data = path.endsWith("/campaigns")
      ? [name]
      : path.endsWith("/adsets")
        ? [{ ...name, campaign_id: id, daily_budget: "500000" }]
        : path.endsWith("/ads")
          ? [{ ...name, adset_id: id }]
          : level
            ? [
                {
                  campaign_id: id,
                  adset_id: id,
                  ad_id: id,
                  date_start: b.day(-1),
                  spend,
                  impressions: "1000",
                  reach: "400",
                },
              ]
            : [];
    return new Response(JSON.stringify({ data }));
  });
}

describe("bajada diaria", () => {
  const account = () =>
    db.from("ad_accounts").select("*").eq("property_id", b.propertyId).single();
  beforeAll(async () => {
    const { error } = await db.from("ad_accounts").insert({
      org_id: b.orgId,
      property_id: b.propertyId,
      platform: "meta",
      external_id: `act_${b.run}`,
      name: "B",
      currency: "ARS",
    });
    if (error) throw error;
    vi.stubEnv("META_SYSTEM_USER_TOKEN", "token-de-mentira");
  });

  it("la demo y el modo simulado no salen a internet", async () => {
    const fetch = fakeMeta("1");
    vi.stubEnv("META_ADS_MODE", "live");
    const demo = await ingestAds(db, { propertyId: b.propertyId, fetch });
    expect(demo.map((r) => r.status)).toEqual(["simulated"]);
    await db
      .from("properties")
      .update({ is_demo: false })
      .eq("id", b.propertyId);
    vi.stubEnv("META_ADS_MODE", "mock");
    const mock = await ingestAds(db, { propertyId: b.propertyId, fetch });
    expect(mock.map((r) => r.status)).toEqual(["simulated"]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("guarda la estructura y los números; la segunda vez los pisa", async () => {
    vi.stubEnv("META_ADS_MODE", "live");
    for (const spend of ["100.50", "120.75"]) {
      const r = await ingestAds(db, {
        propertyId: b.propertyId,
        fetch: fakeMeta(spend),
      });
      expect(r.map((x) => [x.status, x.error])).toEqual([["done", undefined]]);
    }
    const { data } = await db
      .from("ad_insights_daily")
      .select("level, spend_cents")
      .eq("org_id", b.orgId)
      .order("level");
    expect(data).toEqual(
      ["ad", "adset", "campaign"].map((level) => ({
        level,
        spend_cents: 120_75,
      })),
    );
    const { data: reach } = await db
      .from("ad_reach_periods")
      .select("days")
      .eq("org_id", b.orgId)
      .eq("level", "ad")
      .order("days");
    expect(reach?.map((r) => r.days)).toEqual([7, 30, 90]);
    expect((await account()).data!.last_synced_at).not.toBeNull();
  });

  it("si el token no sirve queda avisado en la cuenta, y se recupera sola", async () => {
    const bad = async () =>
      new Response(JSON.stringify({ error: { code: 190 } }), { status: 400 });
    const r = await ingestAds(db, { propertyId: b.propertyId, fetch: bad });
    expect(r[0]).toMatchObject({ status: "failed", retryable: false });
    expect((await account()).data).toMatchObject({
      status: "error",
      last_error: "El token de Meta no sirve o venció",
    });
    await ingestAds(db, {
      propertyId: b.propertyId,
      onlyFailed: true,
      fetch: fakeMeta("1"),
    });
    expect((await account()).data).toMatchObject({
      status: "active",
      last_error: null,
    });
  });

  it("los públicos llevan solo a quien aceptó y no se dio de baja", async () => {
    const { data: guests } = await db
      .from("guests")
      .insert(
        ["si", "no", "retirado", "baja"].map((n) => ({
          org_id: b.orgId,
          first_name: n,
          email: `${n}-${b.run}@example.com`,
        })),
      )
      .select("id, first_name");
    const id = (n: string) => guests!.find((g) => g.first_name === n)!.id;
    const consent = (n: string, granted: boolean, at: string) => ({
      org_id: b.orgId,
      guest_id: id(n),
      kind: "retargeting",
      granted,
      source: "prueba",
      at,
    });
    const ok = await Promise.all([
      db
        .from("consents")
        .insert([
          consent("si", true, "2026-12-01T00:00:00Z"),
          consent("retirado", true, "2026-12-01T00:00:00Z"),
          consent("retirado", false, "2026-12-02T00:00:00Z"),
          consent("baja", true, "2026-12-01T00:00:00Z"),
        ]),
      db.from("suppressions").insert({
        org_id: b.orgId,
        guest_id: id("baja"),
        channel: "email",
        reason: "unsubscribe",
      }),
    ]);
    expect(ok.map((r) => r.error)).toEqual([null, null]);
    const { data: audience } = await db
      .from("retargeting_audiences")
      .insert({
        org_id: b.orgId,
        property_id: b.propertyId,
        name: "Cotizaron y no señaron",
      })
      .select("id")
      .single();
    await db.from("retargeting_members").insert(
      guests!.map((g) => ({
        audience_id: audience!.id,
        guest_id: g.id,
        org_id: b.orgId,
        until: new Date(Date.now() + 86_400_000).toISOString(),
      })),
    );
    const calls: [string, string, string][] = [];
    const fetch = async (url: string, init?: RequestInit) => {
      calls.push([
        init?.method ?? "GET",
        new URL(url).pathname.replace(/^\/v[\d.]+/, ""),
        String(init?.body ?? ""),
      ]);
      return new Response(JSON.stringify({ id: "777" }));
    };
    const sync = () => syncAudiences(db, { propertyId: b.propertyId, fetch });

    expect(await sync()).toMatchObject([{ status: "done", size: 1 }]);
    expect(calls.map((c) => c.slice(0, 2))).toEqual([
      ["POST", `/act_${b.run}/customaudiences`],
      ["POST", "/777/usersreplace"],
    ]);
    expect(JSON.parse(calls[1]![2]).payload.data).toHaveLength(1);
    expect(calls.map((c) => c[2]).join()).not.toContain("@example.com");

    // Sin cambios no se llama a Meta.
    expect(await sync()).toMatchObject([{ status: "unchanged" }]);
    expect(calls).toHaveLength(2);

    // El único que estaba retira su permiso: el público se borra de Meta.
    await db
      .from("consents")
      .insert(consent("si", false, new Date().toISOString()));
    expect(await sync()).toMatchObject([{ status: "done", size: 0 }]);
    expect(calls.at(-1)!.slice(0, 2)).toEqual(["DELETE", "/777"]);
  });
});
