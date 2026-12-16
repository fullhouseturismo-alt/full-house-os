// Pauta: cuentas hechas a mano (docs/METRICAS.md), de qué anuncio vino cada consulta y qué se lee de
// Meta y Google. Nada sale a internet.
import { describe, expect, it, vi } from "vitest";
import {
  adFromUtm,
  decideOrigin,
  type AdIndex,
  type AdRef,
} from "@/domain/attribution/decide";
import {
  adMetrics,
  fourParts,
  isFatigued,
  matureRate,
  NO_SPEND,
  worseLeads,
  type LeadFacts,
} from "@/domain/metrics/ads";
import {
  googleInsights,
  googleStructure,
} from "@/integrations/google-ads/reports";
import {
  metaError,
  metaInsights,
  metaStructure,
  usagePct,
} from "@/integrations/meta/ads";
import { audienceRows, replaceAudience } from "@/integrations/meta/audiences";

const lead = (o: Partial<LeadFacts> = {}): LeadFacts => ({
  platform: "meta",
  campaign_id: "c",
  adset_id: "s",
  ad_id: "a",
  day: "2026-12-01",
  qualified: true,
  deposit: false,
  deposit_day: null,
  revenue_ars_cents: 0,
  revenue_usd_cents: 0,
  origin_confidence: "verified",
  deposit_confidence: "verified",
  ...o,
});
const paid = (pesos: number, o: Partial<LeadFacts> = {}) =>
  lead({
    deposit: true,
    deposit_day: "2026-12-02",
    revenue_ars_cents: pesos * 100,
    ...o,
  });

describe("números de un anuncio", () => {
  // $ 100.000 de gasto, 5 calificadas, 2 señas de reservas de $ 300.000 y $ 100.000.
  const spend = {
    ...NO_SPEND,
    spend_cents: 100_000_00,
    impressions: 50_000,
    reach: 20_000,
    outbound_clicks: 500,
    video_3s_views: 15_000,
    video_thruplays: 3_000,
    conversations_started: 10,
  };
  const leads = [
    paid(300_000),
    paid(100_000, { deposit_confidence: "proxy", origin_confidence: "proxy" }),
    lead(),
    lead(),
    lead(),
    lead({ qualified: false }),
  ];
  const m = adMetrics(spend, leads, "ARS");

  it("costo por seña y ROAS con el valor total de la reserva", () => {
    expect(m.deposits).toBe(2);
    expect(m.costPerDepositCents.value).toBe(50_000_00);
    expect(m.roas.value).toBe(4);
    expect(m.verifiedRoas).toBe(3);
  });
  it("costo por calificada y tasa a seña", () => {
    expect(m.qualified).toBe(5);
    expect(m.cpqlCents.value).toBe(20_000_00);
    expect(m.leadToDeposit.value).toBeCloseTo(0.4);
  });
  it("CPM, CTR, hook, hold y costo por consulta de la plataforma", () => {
    expect(m.cpmCents).toBe(2_000_00);
    expect(m.outboundCtr).toBeCloseTo(0.01);
    expect(m.hookRate).toBeCloseTo(0.3);
    expect(m.holdRate).toBeCloseTo(0.2);
    expect(m.cplCents).toBe(10_000_00);
  });
  it("la etiqueta es la más baja de sus entradas", () => {
    expect(m.roas.confidence).toBe("proxy");
    expect(
      adMetrics(spend, [paid(1, { deposit_confidence: "hypothesis" })], "ARS")
        .costPerDepositCents.confidence,
    ).toBe("hypothesis");
  });
  it("frecuencia: con el alcance del período es VERIFICADO, con el promedio por día PROXY", () => {
    expect(m.frequency).toEqual({ value: 2.5, confidence: "proxy" });
    expect(
      adMetrics(spend, [], "ARS", { impressions: 50_000, reach: 10_000 })
        .frequency,
    ).toEqual({ value: 5, confidence: "verified" });
  });
  it("sin señas no inventa un costo, y sin gasto no hay ROAS", () => {
    expect(
      adMetrics(spend, [lead()], "ARS").costPerDepositCents.value,
    ).toBeNull();
    expect(adMetrics(NO_SPEND, leads, "ARS").roas.value).toBeNull();
  });
  it("no mezcla pesos con dólares", () => {
    const usd = adMetrics(
      spend,
      [paid(0, { revenue_usd_cents: 500_00 }), paid(100_000)],
      "ARS",
    );
    expect(usd.deposits).toBe(2);
    expect(usd.revenueCents).toBe(100_000_00);
    expect(usd.otherCurrencyDeposits).toBe(1);
  });
});

describe("lectura de 4 partes", () => {
  const of = (ad: string, spend_cents: number, impressions: number) => ({
    ad,
    metrics: adMetrics(
      { ...NO_SPEND, spend_cents, impressions, reach: 100 },
      [lead()],
      "ARS",
    ),
  });
  it("porcentaje del gasto y puesto, solo entre los del conjunto", () => {
    const r = fourParts([of("uno", 25_00, 1000), of("dos", 75_00, 2000)]);
    expect(r.map((x) => [x.ad, x.spendShare])).toEqual([
      ["dos", 0.75],
      ["uno", 0.25],
    ]);
    expect(r[0]!.position).toEqual({
      frequency: 2,
      cpm: 2,
      costPerDeposit: null,
      cpql: 2,
    });
  });
});

describe("calidad de las consultas", () => {
  const today = "2026-12-31";
  const group = (n: number, deposits: number, day: string) =>
    Array.from({ length: n }, (_, i) =>
      i < deposits ? paid(100, { day, deposit_day: day }) : lead({ day }),
    );
  const side = (cents: number, leads: LeadFacts[]) => ({
    leads,
    metrics: adMetrics({ ...NO_SPEND, spend_cents: cents }, leads, "ARS"),
  });
  const before = side(10_000_00, group(10, 5, "2026-11-10"));
  it("avisa si la consulta es más barata pero señan menos", () => {
    expect(
      worseLeads(side(10_000_00, group(20, 4, "2026-12-10")), before, today),
    ).toEqual({ from: 0.5, to: 0.2 });
  });
  it("una caída chica de la tasa no avisa", () => {
    expect(
      worseLeads(side(10_000_00, group(20, 9, "2026-12-10")), before, today),
    ).toBeNull();
  });
  it("no avisa si la tasa se mantiene, ni con pocas consultas", () => {
    expect(
      worseLeads(side(10_000_00, group(20, 10, "2026-12-10")), before, today),
    ).toBeNull();
    expect(
      worseLeads(side(1_00, group(9, 0, "2026-12-10")), before, today),
    ).toBeNull();
  });
  it("las consultas de la última semana no cuentan como peores", () => {
    expect(matureRate(group(20, 0, "2026-12-28"), today).rate).toBeNull();
    // Señó a los 9 días: en los dos períodos se miran solo los primeros 7.
    expect(
      matureRate(
        [paid(1, { day: "2026-12-01", deposit_day: "2026-12-10" })],
        today,
      ).rate,
    ).toBe(0);
  });
});

describe("fatiga creativa", () => {
  const days = (o: {
    ctr: [number, number];
    hook?: [number, number];
    frequency?: (i: number) => number;
  }) =>
    Array.from({ length: 14 }, (_, i) => ({
      date: `2026-12-${String(i + 1).padStart(2, "0")}`,
      frequency: (o.frequency ?? ((n) => 1 + n / 10))(i),
      impressions: 1000,
      outbound_clicks: o.ctr[i < 7 ? 0 : 1],
      video_3s_views: o.hook?.[i < 7 ? 0 : 1] ?? 0,
    }));
  it("foto: sube la frecuencia y cae el CTR", () => {
    expect(isFatigued(days({ ctr: [20, 15] }))).toBe(true);
  });
  it("una caída chica es ruido", () => {
    expect(isFatigued(days({ ctr: [100, 97] }))).toBe(false);
  });
  it("video: tiene que caer también el hook rate", () => {
    expect(isFatigued(days({ ctr: [20, 15], hook: [300, 310] }))).toBe(false);
    expect(isFatigued(days({ ctr: [20, 15], hook: [300, 200] }))).toBe(true);
  });
  it("si la frecuencia no sube 3 días seguidos, no", () => {
    expect(
      isFatigued(days({ ctr: [20, 15], frequency: (i) => (i === 12 ? 1 : 2) })),
    ).toBe(false);
  });
  it("con menos de una semana no hay con qué comparar", () => {
    expect(isFatigued(days({ ctr: [20, 15] }).slice(8))).toBe(false);
  });
});

describe("de qué anuncio vino", () => {
  const ad: AdRef = {
    platform: "meta",
    campaignId: "C1",
    adsetId: "S1",
    adId: "A1",
  };
  const index: AdIndex = {
    byId: new Map([["A1", ad]]),
    byName: new Map<string, AdRef | null>([
      ["video atardecer", ad],
      ["repetido", null],
    ]),
  };
  const at = "2026-12-10T12:00:00Z";
  const visit = (o: object, when = "2026-12-09T12:00:00Z") => ({
    at: when,
    utm: {},
    clickIds: {},
    ...o,
  });

  it("clic a WhatsApp: gana a todo lo demás y es VERIFICADO", () => {
    expect(
      decideOrigin(
        {
          at,
          referral: { source_id: "A1", source_type: "ad", ctwa_clid: "x" },
          visits: [visit({ clickIds: { gclid: "g" } })],
        },
        index,
      ),
    ).toMatchObject({
      model: "ctwa",
      adId: "A1",
      campaignId: "C1",
      confidence: "verified",
    });
  });
  it("anuncio sin marca de clic: PROXY. Publicación sin pauta: nada", () => {
    const r = { source_id: "A1", source_type: "ad" };
    expect(
      decideOrigin({ at, referral: r, visits: [] }, index)?.confidence,
    ).toBe("proxy");
    expect(
      decideOrigin(
        { at, referral: { ...r, source_type: "post" }, visits: [] },
        index,
      ),
    ).toBeNull();
  });
  it("último clic pago dentro de los 90 días", () => {
    const o = decideOrigin(
      {
        at,
        referral: null,
        visits: [
          visit({ clickIds: { gclid: "viejo" } }, "2026-12-01T00:00:00Z"),
          visit({
            utm: { utm_source: "facebook", utm_content: "A1" },
            clickIds: { fbclid: "f" },
          }),
        ],
      },
      index,
    );
    expect(o).toMatchObject({
      platform: "meta",
      adId: "A1",
      confidence: "verified",
    });
    expect(
      decideOrigin(
        {
          at,
          referral: null,
          visits: [visit({ clickIds: { gclid: "g" } }, "2026-08-01T00:00:00Z")],
        },
        index,
      ),
    ).toBeNull();
  });
  it("fbclid solo no prueba pauta: Meta lo agrega a cualquier link", () => {
    expect(
      decideOrigin(
        { at, referral: null, visits: [visit({ clickIds: { fbclid: "f" } })] },
        index,
      ),
    ).toBeNull();
  });
  it("UTM sin ID de clic: PROXY", () => {
    expect(
      decideOrigin(
        {
          at,
          referral: null,
          visits: [
            visit({
              utm: { utm_source: "facebook", utm_content: "Video+Atardecer" },
            }),
          ],
        },
        index,
      ),
    ).toMatchObject({ adId: "A1", confidence: "proxy" });
  });
  it("un nombre repetido no alcanza para saber cuál es", () => {
    expect(adFromUtm({ utm_content: "repetido" }, index, null)).toBeNull();
  });
});

const json = (body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { headers });

describe("Meta", () => {
  it("lee el día de cada anuncio sin sumar dos veces la misma acción", async () => {
    const fetch = vi.fn(async (url: string) =>
      json({
        data: url.includes("level=ad&")
          ? [
              {
                campaign_id: "C1",
                adset_id: "S1",
                ad_id: "A1",
                date_start: "2026-12-10",
                spend: "1234.56",
                impressions: "1000",
                reach: "800",
                frequency: "1.25",
                clicks: "40",
                outbound_clicks: [
                  { action_type: "outbound_click", value: "12" },
                ],
                video_thruplay_watched_actions: [
                  { action_type: "video_view", value: "30" },
                ],
                actions: [
                  { action_type: "video_view", value: "300" },
                  {
                    action_type:
                      "onsite_conversion.messaging_conversation_started_7d",
                    value: "5",
                  },
                  { action_type: "omni_purchase", value: "2" },
                  { action_type: "purchase", value: "2" },
                ],
                action_values: [
                  { action_type: "purchase", value: "500000.50" },
                ],
              },
            ]
          : [],
      }),
    );
    const [r, ...rest] = await metaInsights({ token: "t", fetch }, "act_1", {
      from: "2026-12-04",
      to: "2026-12-10",
    });
    expect(rest).toHaveLength(0);
    expect(r).toMatchObject({
      level: "ad",
      externalId: "A1",
      spendCents: 1234_56,
      outboundClicks: 12,
      video3s: 300,
      thruplays: 30,
      conversations: 5,
      conversions: 2,
      conversionValueCents: 500000_50,
    });
    // El token nunca va en la dirección.
    expect(fetch.mock.calls.every(([u]) => !u.includes("token"))).toBe(true);
  });
  it("sigue las páginas con el cursor y frena si la cuota está alta", async () => {
    const sleep = vi.fn(async () => {});
    const fetch = vi.fn(async (url: string) =>
      url.includes("/campaigns")
        ? url.includes("after=X")
          ? json({ data: [{ id: "2", name: "Dos" }] })
          : json(
              {
                data: [{ id: "1", name: "Uno" }],
                paging: {
                  cursors: { after: "X" },
                  next: "https://x?access_token=t",
                },
              },
              { "x-fb-ads-insights-throttle": '{"app_id_util_pct":90}' },
            )
        : json({ data: [] }),
    );
    const s = await metaStructure({ token: "t", fetch, sleep }, "act_1");
    expect(s.campaigns.map((c) => c.id)).toEqual(["1", "2"]);
    expect(sleep).toHaveBeenCalledTimes(1);
  });
  it("entiende el uso y los errores", () => {
    expect(
      usagePct(
        new Headers({
          "x-business-use-case-usage":
            '{"1":[{"call_count":12,"total_time":80,"estimated_time_to_regain_access":500}]}',
        }),
      ),
    ).toBe(80);
    const kind = (status: number, code: number) =>
      metaError(status, { error: { code } }).kind;
    expect(kind(400, 80000)).toBe("throttled");
    expect(kind(400, 190)).toBe("auth");
    expect(kind(403, 200)).toBe("auth");
    expect(kind(500, 1)).toBe("server");
    expect(kind(400, 100)).toBe("request");
  });
});

describe("públicos de retargeting", () => {
  it("emails y teléfonos salen solo cifrados", async () => {
    const rows = audienceRows([
      { email: "Ana@Example.com", phone: "+5493515551234" },
      { email: null, phone: null },
    ]);
    expect(rows.length).toBeGreaterThan(0);
    for (const [email, phone] of rows) {
      expect(email).toMatch(/^[0-9a-f]{64}$/);
      expect(phone).toMatch(/^[0-9a-f]{64}$/);
    }
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => json({}));
    await replaceAudience({ token: "t", fetch }, "99", rows);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toContain("/99/usersreplace");
    const body = String(init!.body);
    expect(body.toLowerCase()).not.toContain("ana@");
    expect(body).not.toContain("5551234");
    expect(JSON.parse(body).session.last_batch_flag).toBe(true);
  });
});

describe("Google Ads", () => {
  const client = (body: unknown) => ({
    accessToken: "a",
    managerId: "1",
    fetch: async () => json(body),
  });
  it("pasa millonésimas a centavos, con números como texto o como número", async () => {
    const rows = await googleInsights(
      client([
        {
          results: [
            {
              campaign: { id: "7", name: "Marca" },
              adGroup: { id: 8, name: "Cabañas" },
              segments: { date: "2026-12-10" },
              metrics: {
                costMicros: "12345600",
                impressions: 100,
                clicks: "9",
                conversions: 1,
              },
            },
          ],
        },
      ]),
      "123",
      { from: "2026-12-10", to: "2026-12-10" },
    );
    expect(
      rows.map((r) => [r.level, r.externalId, r.spendCents, r.clicks]),
    ).toEqual([
      ["campaign", "7", 12_35, 9],
      ["adset", "8", 12_35, 9],
    ]);
  });
  it("una respuesta vacía no rompe", async () => {
    expect((await googleStructure(client([]), "123")).campaigns).toEqual([]);
  });
});
