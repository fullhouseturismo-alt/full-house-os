// Adaptador de Channex con respuestas grabadas (fixtures): cliente con reintentos y errores sin la
// clave, encabezados de uso, firma del webhook, armado del ARI (las pruebas de certificación 2 a
// 10 salen en un solo pedido), montos sin float y lectura de revisiones. Nada sale a la red.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  buildAvailabilityValues,
  buildRestrictionValues,
  bufferByNight,
  combineRestrictions,
  compress,
  segmentFromPayload,
  segmentsSpan,
  occupancyRates,
  type RatePlanTarget,
} from "@/domain/channels/channex-ari";
import {
  channelFromOta,
  commissionPct,
  configuredCommission,
  roomCents,
  roomKey,
} from "@/domain/channels/channex-bookings";
import { backoffSeconds } from "@/domain/channels/channex-push";
import { ChannexClient, parseRateLimit } from "@/integrations/channex/client";
import { ChannexMockServer } from "@/integrations/channex/mock";
import {
  signChannex,
  verifyChannexRequest,
} from "@/integrations/channex/signature";
import {
  centsToDecimal,
  ChannexError,
  decimalToCents,
  RevisionSchema,
  WebhookBodySchema,
} from "@/integrations/channex/types";
import {
  externalIdFor,
  storedFromWebhook,
} from "@/integrations/channex/webhook";

const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../fixtures/channex/${name}.json`, import.meta.url),
      "utf8",
    ),
  );

const KEY = "clave-secreta-de-prueba-123";
const P = "716305c4-561a-4561-a187-7f5b8aeb5920";

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function fakeFetch(responses: Response[]) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const r = responses.shift();
    if (!r) throw new Error("Sin respuesta grabada");
    return r;
  };
  return { fn, calls };
}

const client = (fetch: (u: string, i?: RequestInit) => Promise<Response>) =>
  new ChannexClient(KEY, "https://staging.channex.io", { fetch, backoffMs: 0 });

describe("cliente de Channex", () => {
  it("manda la clave en user-api-key y lee una revisión", async () => {
    const f = fakeFetch([json(fixture("booking-revision-new"))]);
    const rev = await client(f.fn).getBookingRevision(
      "03dd7198-c5b7-493c-a889-74d0c2211de7",
    );
    expect(rev.attributes.status).toBe("new");
    expect(rev.attributes.rooms).toHaveLength(1);
    expect(f.calls[0].url).toBe(
      "https://staging.channex.io/api/v1/booking_revisions/03dd7198-c5b7-493c-a889-74d0c2211de7",
    );
    expect(new Headers(f.calls[0].init?.headers).get("user-api-key")).toBe(KEY);
  });

  it("reintenta ante 429 respetando Retry-After y ante 5xx, y después anda", async () => {
    const f = fakeFetch([
      json(fixture("error-429"), 429, { "retry-after": "0" }),
      json({}, 502),
      json({ meta: { message: "Success" } }),
    ]);
    await client(f.fn).ackBookingRevision("abc");
    expect(f.calls).toHaveLength(3);
  });

  it("no reintenta un 401 y el error no lleva la clave ni ids", async () => {
    const f = fakeFetch([json(fixture("error-401"), 401)]);
    const err = await client(f.fn)
      .getProperty(P)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ChannexError);
    expect((err as ChannexError).status).toBe(401);
    expect((err as Error).message).not.toContain(KEY);
    expect((err as Error).message).not.toContain(P);
    expect(f.calls).toHaveLength(1);
  });

  it("caída de Channex: corta después de los reintentos con el último error", async () => {
    const f = fakeFetch([
      json({}, 503),
      json({}, 503),
      json({}, 503),
      json({}, 503),
    ]);
    const err = await client(f.fn)
      .updateAvailability([])
      .catch((e: unknown) => e);
    expect((err as ChannexError).status).toBe(503);
    expect(f.calls).toHaveLength(4);
  });

  it("un 429 con espera larga no bloquea: devuelve el error con los segundos", async () => {
    const f = fakeFetch([
      json(fixture("error-429"), 429, { "retry-after": "120" }),
    ]);
    const err = await client(f.fn)
      .updateRestrictions([])
      .catch((e: unknown) => e);
    expect((err as ChannexError).retryAfterSeconds).toBe(120);
    expect(f.calls).toHaveLength(1);
  });

  it("lee las advertencias de un envío parcial", async () => {
    const f = fakeFetch([json(fixture("restrictions-warnings"))]);
    const r = await client(f.fn).updateRestrictions([]);
    expect(r.meta?.warnings).toHaveLength(1);
  });

  it("lee el encabezado RateLimit y se queda con la ventana más justa", () => {
    expect(
      parseRateLimit(
        '"api-key-minute";r=299;t=60, "account-route-minute";r=3;t=41',
      ),
    ).toEqual({ remaining: 3, resetSeconds: 41 });
    expect(parseRateLimit(null)).toBeNull();
  });
});

describe("firma del webhook", () => {
  const body = JSON.stringify(fixture("webhook-booking"));
  const secret = "s3cr3t";
  const ts = "1700000000";

  it("acepta HMAC válido (también en rotación con dos firmas)", () => {
    const sig = signChannex(secret, ts, body);
    for (const header of [sig, `${"0".repeat(64)},${sig}`])
      expect(
        verifyChannexRequest({
          secret,
          rawBody: body,
          headers: new Headers({
            "x-hmac-timestamp": ts,
            "x-hmac-signature-256": header,
          }),
          nowSeconds: Number(ts) + 10,
        }),
      ).toEqual({ ok: true, method: "hmac" });
  });

  it("rechaza firma inválida, cuerpo cambiado, reloj viejo o sin firma", () => {
    const sig = signChannex(secret, ts, body);
    const check = (raw: string, h: Record<string, string>, now = Number(ts)) =>
      verifyChannexRequest({
        secret,
        rawBody: raw,
        headers: new Headers(h),
        nowSeconds: now,
      });
    expect(
      check(body, { "x-hmac-timestamp": ts, "x-hmac-signature-256": "00ff" })
        .ok,
    ).toBe(false);
    expect(
      check(`${body} `, { "x-hmac-timestamp": ts, "x-hmac-signature-256": sig })
        .ok,
    ).toBe(false);
    expect(
      check(
        body,
        { "x-hmac-timestamp": ts, "x-hmac-signature-256": sig },
        Number(ts) + 900,
      ),
    ).toEqual({
      ok: false,
      reason: "reloj",
    });
    expect(check(body, {})).toEqual({ ok: false, reason: "sin_firma" });
  });

  it("acepta el encabezado secreto propio y rechaza uno distinto", () => {
    const h = (v: string) => new Headers({ "x-fhos-webhook-secret": v });
    expect(
      verifyChannexRequest({ secret, rawBody: body, headers: h(secret) }).ok,
    ).toBe(true);
    expect(
      verifyChannexRequest({ secret, rawBody: body, headers: h("otro") }).ok,
    ).toBe(false);
    expect(
      verifyChannexRequest({ secret: "", rawBody: body, headers: h("") }).ok,
    ).toBe(false);
  });

  it("el aviso se guarda con el id de la revisión (aviso y feed no duplican)", () => {
    const s = storedFromWebhook(fixture("webhook-booking"))!;
    expect(externalIdFor(s)).toBe(
      "revision:80b3b60c-5e24-35c5-ad1b-da67cd704093",
    );
    expect(WebhookBodySchema.safeParse({ nada: 1 }).success).toBe(false);
  });
});

describe("plata sin float", () => {
  it("convierte decimales de Channex a centavos y vuelve", () => {
    expect(decimalToCents("456.23")).toBe(45623);
    expect(decimalToCents("200")).toBe(20000);
    expect(decimalToCents("0.105")).toBe(11);
    expect(decimalToCents(null)).toBe(0);
    expect(() => decimalToCents("12,50")).toThrow(ChannexError);
    expect(centsToDecimal(45623)).toBe("456.23");
    expect(centsToDecimal(5)).toBe("0.05");
  });

  it("comisión en % con dos decimales y la configurada por canal", () => {
    expect(commissionPct(1000, 22000)).toBe(4.55);
    expect(commissionPct(0, 22000)).toBe(0);
    expect(
      configuredCommission({ ota_commission_pct: { booking: 15 } }, "booking"),
    ).toBe(15);
    expect(configuredCommission({}, "airbnb")).toBe(0);
  });

  it("monto de la habitación: el total o la suma de noches", () => {
    const rev = RevisionSchema.parse(
      (fixture("booking-revision-new") as { data: unknown }).data,
    );
    expect(roomCents(rev.attributes.rooms[0])).toBe(20000);
    expect(
      roomCents({
        ...rev.attributes.rooms[0],
        amount: null,
        days: { a: "10.50", b: "10.50" },
      }),
    ).toBe(2100);
  });
});

describe("canales y claves", () => {
  it("reconoce la OTA por nombre", () => {
    expect(channelFromOta("Booking.com")).toBe("booking");
    expect(channelFromOta("AirBNB")).toBe("airbnb");
    expect(channelFromOta("Expedia")).toBe("expedia");
    expect(channelFromOta("Despegar.com")).toBe("despegar");
    expect(channelFromOta("Google Hotel ARI")).toBe("google");
    expect(channelFromOta("Agoda")).toBe("agoda");
    expect(channelFromOta("Hostelworld")).toBe("hostelworld");
    expect(channelFromOta("Offline")).toBe("other");
  });
  it("una clave por habitación", () => {
    expect(roomKey("b", 0)).toBe("b");
    expect(roomKey("b", 1)).toBe("b#2");
  });
  it("espera exponencial con tope", () => {
    expect(backoffSeconds(1)).toBe(30);
    expect(backoffSeconds(3)).toBe(120);
    expect(backoffSeconds(20)).toBe(3600);
  });
});

// ---------- ARI: pruebas de certificación como armado puro ----------
const TWIN = "twin";
const DOUBLE = "double";
const BAR = "bar";
const BB = "bb";
const targets: RatePlanTarget[] = [
  {
    unitTypeId: TWIN,
    ratePlanId: BAR,
    externalId: "rp-twin-bar",
    sellMode: "per_room",
    occupancies: [2],
  },
  {
    unitTypeId: TWIN,
    ratePlanId: BB,
    externalId: "rp-twin-bb",
    sellMode: "per_room",
    occupancies: [2],
  },
  {
    unitTypeId: DOUBLE,
    ratePlanId: BAR,
    externalId: "rp-double-bar",
    sellMode: "per_room",
    occupancies: [2],
  },
  {
    unitTypeId: DOUBLE,
    ratePlanId: BB,
    externalId: "rp-double-bb",
    sellMode: "per_room",
    occupancies: [2],
  },
];
const rate = (t: string, p: string, date: string, price: number) => ({
  unit_type_id: t,
  rate_plan_id: p,
  date,
  price_cents: price,
  extra_adult_cents: 0,
});
const restriction = (
  t: string,
  p: string | null,
  date: string,
  r: Partial<Record<string, unknown>>,
) => ({
  unit_type_id: t,
  rate_plan_id: p,
  channel: null,
  date,
  min_nights: null,
  max_nights: null,
  closed: false,
  closed_to_arrival: false,
  closed_to_departure: false,
  ...r,
});

describe("ARI (certificación de Channex)", () => {
  it("2 y 3: cambios de un día en varias tarifas van juntos en un solo envío", () => {
    const values = buildRestrictionValues({
      externalPropertyId: P,
      targets: targets.filter((t) => t.externalId !== "rp-twin-bb"),
      rates: [
        rate(TWIN, BAR, "2027-11-21", 33300),
        rate(DOUBLE, BAR, "2027-11-25", 44400),
        rate(DOUBLE, BB, "2027-11-29", 45623),
      ],
      restrictions: [],
      from: "2027-11-21",
      to: "2027-11-29",
    });
    // Un solo arreglo = un solo POST /restrictions.
    const priced = values.filter((v) => "rate" in v && v.rate);
    expect(
      priced.map((v) => [v.rate_plan_id, "date" in v ? v.date : null, v.rate]),
    ).toEqual([
      ["rp-twin-bar", "2027-11-21", "333.00"],
      ["rp-double-bar", "2027-11-25", "444.00"],
      ["rp-double-bb", "2027-11-29", "456.23"],
    ]);
  });

  it("4 y 8: rangos de fechas se mandan como date_from/date_to", () => {
    const days = (from: string, n: number) =>
      Array.from({ length: n }, (_, i) => {
        const d = new Date(`${from}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + i);
        return d.toISOString().slice(0, 10);
      });
    const values = buildRestrictionValues({
      externalPropertyId: P,
      targets: [targets[0]],
      rates: days("2027-11-01", 10).map((d) => rate(TWIN, BAR, d, 24100)),
      restrictions: [],
      from: "2027-11-01",
      to: "2027-11-10",
    });
    expect(values).toHaveLength(1);
    expect(values[0]).toMatchObject({
      date_from: "2027-11-01",
      date_to: "2027-11-10",
      rate: "241.00",
    });
  });

  it("5, 6 y 7: estadía mínima, cierre, CTA, CTD y máxima con la más restrictiva", () => {
    const values = buildRestrictionValues({
      externalPropertyId: P,
      targets: [targets[0]],
      rates: [rate(TWIN, BAR, "2027-11-14", 10000)],
      restrictions: [
        restriction(TWIN, null, "2027-11-14", {
          min_nights: 2,
          closed_to_arrival: true,
          max_nights: 6,
        }),
        restriction(TWIN, BAR, "2027-11-14", {
          min_nights: 3,
          max_nights: 4,
          closed: true,
        }),
        restriction(TWIN, BB, "2027-11-14", {
          min_nights: 9,
          closed_to_departure: true,
        }),
        {
          ...restriction(TWIN, null, "2027-11-14", { min_nights: 20 }),
          channel: "booking",
        },
      ],
      from: "2027-11-14",
      to: "2027-11-14",
    });
    expect(values[0]).toMatchObject({
      date: "2027-11-14",
      rate: "100.00",
      min_stay_arrival: 3,
      max_stay: 4,
      closed_to_arrival: true,
      closed_to_departure: false,
      stop_sell: true,
    });
  });

  it("sin precio cargado la fecha va cerrada (Channex no acepta precio 0)", () => {
    const values = buildRestrictionValues({
      externalPropertyId: P,
      targets: [targets[0]],
      rates: [],
      restrictions: [],
      from: "2027-11-14",
      to: "2027-11-15",
    });
    expect(values).toEqual([
      expect.objectContaining({
        date_from: "2027-11-14",
        date_to: "2027-11-15",
        stop_sell: true,
      }),
    ]);
    expect(values[0]).not.toHaveProperty("rate");
  });

  it("plan por persona: un precio por ocupación con el adicional desde el tercer adulto", () => {
    expect(
      occupancyRates(
        { ...rate(TWIN, BAR, "x", 100_00), extra_adult_cents: 15_50 },
        [1, 2, 3, 4],
      ),
    ).toEqual([
      { occupancy: 1, rate: "100.00" },
      { occupancy: 2, rate: "100.00" },
      { occupancy: 3, rate: "115.50" },
      { occupancy: 4, rate: "131.00" },
    ]);
  });

  it("9 y 10: disponibilidad por tipo y fecha, con rangos, en un solo envío", () => {
    const availability = [
      { unit_type_id: TWIN, night: "2027-11-21", available: 7 },
      { unit_type_id: DOUBLE, night: "2027-11-25", available: 0 },
      ...["2027-11-10", "2027-11-11", "2027-11-12"].map((n) => ({
        unit_type_id: TWIN,
        night: n,
        available: 3,
      })),
    ];
    const values = buildAvailabilityValues({
      externalPropertyId: P,
      roomTypeByUnitType: new Map([
        [TWIN, "rt-twin"],
        [DOUBLE, "rt-double"],
      ]),
      availability,
      buffers: [],
      from: "2027-11-01",
      to: "2027-11-30",
    });
    expect(values).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          room_type_id: "rt-twin",
          date: "2027-11-21",
          availability: 7,
        }),
        expect.objectContaining({
          room_type_id: "rt-double",
          date: "2027-11-25",
          availability: 0,
        }),
        expect.objectContaining({
          room_type_id: "rt-twin",
          date_from: "2027-11-10",
          date_to: "2027-11-12",
          availability: 3,
        }),
      ]),
    );
    expect(values).toHaveLength(3);
  });

  it("el colchón para venta directa no se ofrece a las OTAs", () => {
    const buf = bufferByNight(
      [
        {
          unit_type_id: TWIN,
          starts_on: "2027-01-01",
          ends_on: "2027-01-03",
          channel: "booking",
        },
        {
          unit_type_id: TWIN,
          starts_on: "2027-01-02",
          ends_on: "2027-01-03",
          channel: null,
        },
        {
          unit_type_id: TWIN,
          starts_on: "2027-01-01",
          ends_on: "2027-01-02",
          channel: "direct_web",
        },
      ],
      "2027-01-01",
      "2027-01-05",
    );
    expect(buf.get(`${TWIN}|2027-01-01`)).toBe(1);
    expect(buf.get(`${TWIN}|2027-01-02`)).toBe(2);
    const values = buildAvailabilityValues({
      externalPropertyId: P,
      roomTypeByUnitType: new Map([[TWIN, "rt"]]),
      availability: [{ unit_type_id: TWIN, night: "2027-01-02", available: 1 }],
      buffers: [
        {
          unit_type_id: TWIN,
          starts_on: "2027-01-01",
          ends_on: "2027-01-03",
          channel: "booking",
        },
        {
          unit_type_id: TWIN,
          starts_on: "2027-01-02",
          ends_on: "2027-01-03",
          channel: null,
        },
      ],
      from: "2027-01-02",
      to: "2027-01-02",
    });
    expect(values[0]).toMatchObject({ availability: 0 });
  });

  it("13: los pedidos de la cola no se mezclan; los viejos sin scope valen como todo", () => {
    const segs = [
      segmentFromPayload({ unit_type_ids: ["b"], from: "2027-01-05", to: "2027-01-07", scope: "rates", rate_plan_ids: ["p"] }),
      segmentFromPayload({ unit_type_ids: ["a", "b"], from: "2027-01-01", to: "2027-01-03" }),
    ];
    expect(segs[0]).toEqual({ scope: "rates", unitTypeIds: ["b"], ratePlanIds: ["p"], from: "2027-01-05", to: "2027-01-07", dates: null });
    expect(segs[1].scope).toBe("all");
    expect(segmentsSpan(segs)).toEqual({ unitTypeIds: ["a", "b"], from: "2027-01-01", to: "2027-01-07" });
    expect(segmentsSpan([segmentFromPayload({ unit_type_ids: [], from: "2027-01-01", to: "2027-01-01" })])?.unitTypeIds).toBeNull();
    expect(
      compress(
        [
          ["2027-01-02", 1],
          ["2027-01-01", 1],
          ["2027-01-04", 1],
        ],
        String,
      ),
    ).toHaveLength(2);
    expect(combineRestrictions([])).toEqual({
      min_stay_arrival: 1,
      max_stay: 0,
      closed_to_arrival: false,
      closed_to_departure: false,
      stop_sell: false,
    });
  });
});

describe("Channex simulado", () => {
  it("guarda ARI, ofrece revisiones en el feed hasta el ack y simula caídas", async () => {
    const mock = new ChannexMockServer();
    const c = new ChannexClient("k", "https://channex.mock", {
      fetch: mock.fetch,
      backoffMs: 0,
      retries: 0,
    });
    const prop = await c.createProperty({
      title: "X",
      currency: "ARS",
      timezone: "America/Argentina/Buenos_Aires",
      propertyType: "hotel",
    });
    const rt = await c.createRoomType({
      propertyId: prop.id,
      title: "T",
      countOfRooms: 2,
      occAdults: 2,
      occChildren: 0,
      defaultOccupancy: 2,
    });
    await c.updateAvailability([
      {
        property_id: prop.id,
        room_type_id: rt.id,
        date_from: "2027-01-01",
        date_to: "2027-01-02",
        availability: 2,
      },
    ]);
    expect(
      await c.readAvailability(prop.id, "2027-01-01", "2027-01-02"),
    ).toEqual({ [rt.id]: { "2027-01-01": 2, "2027-01-02": 2 } });
    const rev = mock.addRevision({ property_id: prop.id, rooms: [] });
    expect(await c.bookingRevisionsFeed()).toHaveLength(1);
    await c.ackBookingRevision(rev.id);
    expect(await c.bookingRevisionsFeed()).toHaveLength(0);
    mock.failures.push({ status: 500 });
    await expect(c.listProperties()).rejects.toThrow(ChannexError);
  });
});
