// Circuito de conversiones: mapa de eventos, cifrado, armado para cada plataforma, rechazos y
// permiso de Google. Las llamadas se simulan: no sale nada a internet.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ConversionContext } from "@/domain/conversions/context";
import { mergeClicks } from "@/domain/conversions/context";
import {
  backoffMinutes,
  type OutboxRow,
  type SendRequest,
} from "@/domain/conversions/dispatch";
import { summarizeHealth } from "@/domain/conversions/health";
import {
  CONVERSION_EVENTS,
  conversionDedupKey,
  conversionEventId,
  GOOGLE_ACTION_NAME,
  MAPPING,
  targetsFor,
} from "@/domain/conversions/mapping";
import { hashForPlatform } from "@/domain/identity/normalize";
import type { FetchLike } from "@/integrations/conversion-http";
import { sendGa4Conversion } from "@/integrations/ga4/conversions";
import { sendGoogleConversion } from "@/integrations/google-ads/conversions";
import {
  exchangeGoogleCode,
  GOOGLE_SCOPES,
  googleAccessToken,
  googleAuthUrl,
} from "@/integrations/google-ads/oauth";
import { sendMetaConversion } from "@/integrations/meta/conversions";
import { sendTikTokConversion } from "@/integrations/tiktok/conversions";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const NOW = new Date("2026-12-16T15:00:00Z");

describe("mapa de eventos", () => {
  it("es idéntico a la tabla de docs/INTEGRACIONES.md", () => {
    const doc = readFileSync("docs/INTEGRACIONES.md", "utf8");
    for (const event of CONVERSION_EVENTS) {
      const row = doc
        .split("\n")
        .find((l) => l.startsWith("|") && l.includes(`\`${event}\``));
      const cells = row!
        .split("|")
        .slice(2, 7)
        .map((c) => c.trim());
      const m = MAPPING[event];
      expect(cells).toEqual([
        `\`${m.metaWeb}\``,
        m.metaMessaging ? `\`${m.metaMessaging}\`` : "(no aplica)",
        m.google ? `Acción "${GOOGLE_ACTION_NAME[m.google]}"` : "(no se envía)",
        `\`${m.tiktok}\``,
        `\`${m.ga4}\``,
      ]);
    }
  });
  it("manda una por plataforma y la misma clave si se repite", () => {
    expect(
      targetsFor("deposit_paid", { fromAd: false }).map((t) => t.kind),
    ).toEqual([
      "meta_capi_web",
      "google_click_conversion",
      "tiktok_event",
      "ga4_event",
    ]);
    expect(targetsFor("quote_sent", { fromAd: true })[0]!.kind).toBe(
      "meta_capi_messaging",
    );
    expect(
      targetsFor("booking_started", { fromAd: true }).map((t) => t.platform),
    ).toEqual(["meta", "tiktok", "ga4"]);
    expect(conversionDedupKey("meta", "deposit_paid", "q1")).toBe(
      "meta:deposit_paid:q1",
    );
    expect(conversionEventId("deposit_paid", "q1")).toBe("deposit:q1");
  });
});

describe("cifrado por plataforma", () => {
  it("Meta: teléfono solo con dígitos, con y sin el 9 argentino", () => {
    expect(hashForPlatform("meta", "phone", "0351 15 512-3456")).toEqual([
      sha("5493515123456"),
      sha("543515123456"),
    ]);
    expect(hashForPlatform("meta", "phone", "+1 650 555 1212")).toEqual([
      sha("16505551212"),
    ]);
  });
  it("Google y TikTok: teléfono con +", () => {
    for (const p of ["google", "tiktok"] as const)
      expect(hashForPlatform(p, "phone", "+5493515123456")).toEqual([
        sha("+5493515123456"),
      ]);
  });
  it("email en minúsculas; Google además limpia los puntos y el + de Gmail", () => {
    // Ejemplos de la documentación de Meta y de Google.
    expect(hashForPlatform("meta", "email", " John_Smith@gmail.com ")).toEqual([
      "62a14e44f765419d10fea99367361a727c12365e2520f32218d505ed9aa0f62f",
    ]);
    expect(
      hashForPlatform(
        "google",
        "email",
        "Cloudy.SanFrancisco+shopping@gmail.com",
      ),
    ).toEqual([sha("cloudysanfrancisco@gmail.com")]);
    expect(
      hashForPlatform("google", "email", "user.name+NYC@Example.com"),
    ).toEqual([sha("user.name+nyc@example.com")]);
  });
  it("un dato que no sirve no se manda", () => {
    expect(hashForPlatform("meta", "email", "sin-arroba")).toEqual([]);
    expect(hashForPlatform("google", "phone", "123")).toEqual([]);
  });
});

const context = (c: Partial<ConversionContext> = {}): ConversionContext => ({
  clicks: {
    fbc: "fb.1.1.abc",
    fbp: "fb.1.2.3",
    gclid: "G1",
    ttclid: "T1",
    ga: "111.222",
    ga_session: "1765000000",
    ctwa_clid: "CTWA",
  },
  hashed: {
    meta: { em: ["em"], ph: ["ph"] },
    google: { em: ["gem"], ph: ["gph"] },
    tiktok: { em: ["tem"], ph: ["tph"] },
  },
  externalId: "ext",
  countryHash: null,
  ip: "1.2.3.4",
  userAgent: "Navegador",
  pageUrl: "https://reservas.hotel.com/r/hotel/datos?fbclid=abc&in=2027-01-01",
  fromWeb: true,
  item: { id: "u1", name: "Cabaña" },
  optedOut: false,
  ...c,
});
const request = (
  kind: OutboxRow["kind"],
  c: ConversionContext = context(),
  payload: Partial<SendRequest["payload"]> = {},
): SendRequest => ({
  row: { kind } as OutboxRow,
  propertyId: "p",
  now: NOW,
  context: c,
  payload: {
    event: "deposit_paid",
    event_id: "deposit:q1",
    event_time: "2026-12-16T14:00:00.000Z",
    guest_id: "g",
    quote_id: "q1",
    opportunity_id: null,
    conversation_id: null,
    value_cents: 250_000_50,
    currency: "ARS",
    test: false,
    ...payload,
  },
});

type Call = { url: string; headers: Record<string, string>; body: never };
function fake(...answers: [number, unknown][]) {
  const calls: Call[] = [];
  const f: FetchLike = async (url, init) => {
    const raw = init?.body;
    calls.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: (typeof raw === "string"
        ? JSON.parse(raw)
        : Object.fromEntries(raw as URLSearchParams)) as never,
    });
    const [status, body] = answers[Math.min(calls.length, answers.length) - 1]!;
    return new Response(status === 204 ? null : JSON.stringify(body), {
      status,
    });
  };
  return { f, calls };
}

describe("Meta", () => {
  const cfg = { datasetId: "123456", token: "secreto", testEventCode: "TEST1" };
  it("seña en la web: Purchase con valor, mismo id que el píxel y código de prueba", async () => {
    const { f, calls } = fake([200, { events_received: 1 }]);
    const r = await sendMetaConversion(request("meta_capi_web"), cfg, f);
    expect(r).toMatchObject({ status: "sent", simulated: false });
    expect(calls[0]!.url).toMatch(/\/v\d+\.\d\/123456\/events$/);
    expect(calls[0]!.url).not.toContain("secreto");
    expect(calls[0]!.headers.Authorization).toBe("Bearer secreto");
    expect(calls[0]!.body).toEqual({
      test_event_code: "TEST1",
      data: [
        {
          event_name: "Purchase",
          event_id: "deposit:q1",
          event_time: 1797429600,
          action_source: "website",
          event_source_url: "https://reservas.hotel.com/r/hotel/datos",
          custom_data: { value: 250_000.5, currency: "ARS" },
          user_data: {
            em: ["em"],
            ph: ["ph"],
            fbc: "fb.1.1.abc",
            fbp: "fb.1.2.3",
            external_id: ["ext"],
            client_ip_address: "1.2.3.4",
            client_user_agent: "Navegador",
          },
        },
      ],
    });
  });
  it("charla que vino de un anuncio: mensajería con ctwa_clid y el nombre permitido", async () => {
    const { f, calls } = fake([200, {}]);
    await sendMetaConversion(
      request("meta_capi_messaging", context(), { event: "lead_qualified" }),
      { ...cfg, messagingDatasetId: "777777", wabaId: "888" },
      f,
    );
    expect(calls[0]!.url).toContain("/777777/events");
    expect(calls[0]!.body).toMatchObject({
      data: [
        {
          event_name: "LeadSubmitted",
          action_source: "business_messaging",
          messaging_channel: "whatsapp",
          user_data: { whatsapp_business_account_id: "888", ctwa_clid: "CTWA" },
        },
      ],
    });
  });
  it("una charla sin anuncio sale como chat, sin navegador ni página", async () => {
    const { f, calls } = fake([200, {}]);
    await sendMetaConversion(
      request("meta_capi_web", context({ fromWeb: false })),
      cfg,
      f,
    );
    const [event] = (calls[0]!.body as { data: Record<string, unknown>[] })
      .data;
    expect(event).toMatchObject({ action_source: "chat" });
    expect(event).not.toHaveProperty("event_source_url");
    expect(event!.user_data).not.toHaveProperty("client_user_agent");
  });
  it("sin datos o con más de 7 días no llama a Meta", async () => {
    const { f, calls } = fake([200, {}]);
    const empty = context({
      clicks: {},
      hashed: {
        meta: { em: [], ph: [] },
        google: { em: [], ph: [] },
        tiktok: { em: [], ph: [] },
      },
    });
    expect(
      (await sendMetaConversion(request("meta_capi_web", empty), cfg, f))
        .status,
    ).toBe("skipped");
    expect(
      (
        await sendMetaConversion(
          request("meta_capi_web", context(), {
            event_time: "2026-12-01T00:00:00Z",
          }),
          cfg,
          f,
        )
      ).status,
    ).toBe("skipped");
    expect(calls).toHaveLength(0);
  });
  it("token vencido: rechazo definitivo; error pasajero: se reintenta", async () => {
    const bad = fake([400, { error: { code: 190, message: "x" } }]);
    expect(
      await sendMetaConversion(request("meta_capi_web"), cfg, bad.f),
    ).toMatchObject({
      status: "rejected",
      retryable: false,
      error: "El token de Meta no sirve o venció",
    });
    const busy = fake([400, { error: { is_transient: true, message: "x" } }]);
    expect(
      await sendMetaConversion(request("meta_capi_web"), cfg, busy.f),
    ).toMatchObject({ retryable: true });
  });
});

describe("Google Ads", () => {
  const cfg = {
    accessToken: "tok",
    managerId: "1112223333",
    customerId: "4445556666",
    actions: { lead: "901", deposit: "902" },
  };
  it("usa la acción de la seña, el clic y los datos cifrados", async () => {
    const { f, calls } = fake([200, { requestId: "r1" }]);
    const r = await sendGoogleConversion(
      request("google_click_conversion"),
      cfg,
      f,
    );
    expect(r.status).toBe("sent");
    expect(calls[0]!.body).toEqual({
      destinations: [
        {
          loginAccount: { accountType: "GOOGLE_ADS", accountId: "1112223333" },
          operatingAccount: {
            accountType: "GOOGLE_ADS",
            accountId: "4445556666",
          },
          productDestinationId: "902",
        },
      ],
      events: [
        {
          eventTimestamp: "2026-12-16T14:00:00.000Z",
          transactionId: "deposit:q1",
          eventSource: "WEB",
          adIdentifiers: { gclid: "G1" },
          userData: {
            userIdentifiers: [{ emailAddress: "gem" }, { phoneNumber: "gph" }],
          },
          conversionValue: 250_000.5,
          currency: "ARS",
        },
      ],
      encoding: "HEX",
    });
  });
  it("si Google rechaza, guarda el motivo", async () => {
    const { f } = fake([400, { error: { message: "INVALID_ARGUMENT" } }]);
    expect(
      await sendGoogleConversion(request("google_click_conversion"), cfg, f),
    ).toMatchObject({ retryable: false, error: "INVALID_ARGUMENT" });
  });
  it("conectar: pide permiso permanente y exige los dos permisos", async () => {
    const url = new URL(
      googleAuthUrl({ id: "cli" }, "https://app/cb", "estado"),
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      access_type: "offline",
      prompt: "consent",
      state: "estado",
      scope: GOOGLE_SCOPES.join(" "),
    });
    const client = { id: "cli", secret: "s" };
    const token = { access_token: "a", refresh_token: "r" };
    const ok = fake([200, { ...token, scope: GOOGLE_SCOPES.join(" ") }]);
    expect(await exchangeGoogleCode("c", "https://app/cb", client, ok.f)).toBe(
      "r",
    );
    const partial = fake([200, { ...token, scope: GOOGLE_SCOPES[0] }]);
    await expect(
      exchangeGoogleCode("c", "https://app/cb", client, partial.f),
    ).rejects.toThrow("permiso");
    const gone = fake([400, { error: "invalid_grant" }]);
    await expect(googleAccessToken("r", client, gone.f)).rejects.toMatchObject({
      reconnect: true,
    });
  });
});

describe("TikTok", () => {
  const cfg = { pixelCode: "PIXEL", token: "tt" };
  it("manda la compra con ttclid y el mismo id que el píxel", async () => {
    const { f, calls } = fake([200, { code: 0, message: "OK" }]);
    expect(
      (await sendTikTokConversion(request("tiktok_event"), cfg, f)).status,
    ).toBe("sent");
    expect(calls[0]!.headers["Access-Token"]).toBe("tt");
    expect(calls[0]!.body).toMatchObject({
      event_source: "web",
      event_source_id: "PIXEL",
      data: [
        {
          event: "Purchase",
          event_id: "deposit:q1",
          user: { ttclid: "T1", email: "tem", phone: "tph" },
          properties: { value: 250_000.5, currency: "ARS" },
        },
      ],
    });
  });
  it("un 200 con código de error es un rechazo", async () => {
    const { f } = fake([200, { code: 40001, message: "pixel inválido" }]);
    expect(
      await sendTikTokConversion(request("tiktok_event"), cfg, f),
    ).toMatchObject({
      status: "rejected",
      retryable: false,
      error: "pixel inválido",
    });
  });
});

describe("GA4", () => {
  const cfg = { measurementId: "G-TEST", apiSecret: "s" };
  it("valida primero y después envía, unido a la visita", async () => {
    const { f, calls } = fake([200, { validationMessages: [] }], [204, null]);
    expect((await sendGa4Conversion(request("ga4_event"), cfg, f)).status).toBe(
      "sent",
    );
    expect(calls.map((c) => new URL(c.url).pathname)).toEqual([
      "/debug/mp/collect",
      "/mp/collect",
    ]);
    expect(calls[1]!.body).toMatchObject({
      client_id: "111.222",
      events: [
        {
          name: "purchase",
          params: {
            transaction_id: "q1",
            session_id: "1765000000",
            value: 250_000.5,
          },
        },
      ],
    });
  });
  it("si el validador protesta, no se envía", async () => {
    const { f, calls } = fake([
      200,
      { validationMessages: [{ description: "mal" }] },
    ]);
    expect(await sendGa4Conversion(request("ga4_event"), cfg, f)).toMatchObject(
      { status: "rejected", retryable: false, error: "mal" },
    );
    expect(calls).toHaveLength(1);
  });
  it("sin visita web no hay nada para unir", async () => {
    const { f } = fake([200, {}]);
    expect(
      (
        await sendGa4Conversion(
          request("ga4_event", context({ clicks: {} })),
          cfg,
          f,
        )
      ).status,
    ).toBe("skipped");
  });
});

it("los IDs de clic más nuevos ganan y los demás completan", () => {
  const c = mergeClicks(
    { gclid: "nuevo" },
    { gclid: "viejo", wbraid: "w", otro: "x" },
  );
  expect(c).toEqual({ gclid: "nuevo", wbraid: "w" });
});

it("la espera entre intentos se duplica", () => {
  expect([1, 2, 3, 8].map(backoffMinutes)).toEqual([1, 2, 4, 128]);
});

it("la salud separa lo aceptado de lo simulado y lo rechazado", () => {
  const row = (
    kind: OutboxRow["kind"],
    status: OutboxRow["status"],
    simulated: boolean,
    total: number,
  ) => ({ kind, status, simulated, total, last_sent_at: "" });
  const [meta, , tiktok] = summarizeHealth([
    row("meta_capi_web", "sent", false, 3),
    row("meta_capi_messaging", "sent", false, 2),
    row("meta_capi_web", "dead", false, 1),
    row("meta_capi_web", "sent", true, 4),
    row("meta_capi_web", "failed", false, 1),
    row("tiktok_event", "skipped", false, 7),
    row("channex_ari", "sent", false, 99),
  ]);
  expect(meta).toMatchObject({
    sent: 6,
    accepted: 5,
    rejected: 1,
    simulated: 4,
    waiting: 1,
  });
  expect(tiktok).toMatchObject({ sent: 0, skipped: 7 });
});
