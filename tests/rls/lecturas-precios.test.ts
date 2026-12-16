// Si falla una lectura de la que sale un precio o la disponibilidad, se corta: no se cotiza, no se
// manda nada a los canales y el vendedor pasa la conversación a una persona. Hace fallar cada
// lectura contra un hotel descartable. La IA es simulada: no gasta.
import type Anthropic from "@anthropic-ai/sdk";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { Transport } from "@/ai/client";
import { runSellerTurn } from "@/ai/seller/reply";
import { loadStayData } from "@/domain/booking/load";
import { loadUnitTypes, loadWebOffers } from "@/domain/booking-engine/search";
import { provisionChannexProperty } from "@/domain/channels/channex-provision";
import { dispatchAriOutbox, pushAri } from "@/domain/channels/channex-push";
import { loadIcalExport } from "@/domain/channels/ical-export";
import { syncIcalFeeds } from "@/domain/channels/ical-sync";
import { syncPxsol } from "@/domain/channels/pxsol-sync";
import { ingestMessage } from "@/domain/messaging/inbound";
import { enqueueAriPush } from "@/domain/pms/inventory";
import { ChannexClient } from "@/integrations/channex/client";
import { sharedMockServer } from "@/integrations/channex/mock";
import { createDepositLink } from "@/integrations/mercadopago/checkout";
import { mockPxsolReader } from "@/integrations/pxsol/mock";
import { adminClient, failingClient } from "../helpers/supabase";
import {
  createWebHotel,
  createWebQuote,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";

const capture = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({
  captureException: capture,
  captureMessage: vi.fn(),
  flush: async () => true,
}));

const db = adminClient();
const mock = sharedMockServer();
let sent = 0;
const port = new ChannexClient("k", "https://channex.mock", {
  fetch: (...a) => {
    sent++;
    return mock.fetch(...a);
  },
  backoffMs: 0,
  retries: 1,
});
let h: WebHotel;
let unitId: string;

/** La falla corta con esa tabla en el mensaje y queda una sola vez en Sentry. */
async function cuts(source: string, run: () => Promise<unknown>) {
  capture.mockClear();
  await expect(run(), source).rejects.toThrow(`No se pudo leer ${source}`);
  expect(capture, source).toHaveBeenCalledTimes(1);
  expect(capture.mock.calls[0]![1], source).toMatchObject({
    tags: { tipo: "lectura", tabla: source },
  });
}

beforeAll(async () => {
  h = await createWebHotel(db);
  const { data } = await db
    .from("units")
    .select("id")
    .eq("property_id", h.propertyId)
    .single();
  unitId = data!.id;
});
afterAll(async () => {
  await db.from("outbox").delete().eq("org_id", h.orgId);
  await deleteWebHotel(db, h);
});
beforeEach(() => {
  capture.mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("cotizador", () => {
  it.each([
    "unit_types",
    "availability",
    "restrictions",
    "rates",
    "rate_plans",
    "channel_adjustments",
    "payment_price_rules",
  ])("sin %s no cotiza", (source) =>
    cuts(source, () =>
      loadStayData(failingClient(source), h.propertyId, h.day(1), h.day(3)),
    ),
  );

  it("la web corta si no puede leer las unidades, los extras o la fecha guardada", async () => {
    await cuts("unit_types", () =>
      loadUnitTypes(failingClient("unit_types"), h.propertyId),
    );
    await cuts("offers", () =>
      loadWebOffers(failingClient("offers"), h.propertyId, "ARS"),
    );
    const quote = await createWebQuote(db, h, 60);
    await cuts("inventory_blocks", () =>
      loadStayData(
        failingClient("inventory_blocks"),
        h.propertyId,
        h.day(60),
        h.day(62),
        "direct_web",
        quote,
      ),
    );
    // Antes decía que la cotización estaba vencida.
    await cuts("quotes", () =>
      createDepositLink(failingClient("quotes"), quote),
    );
  });
});

describe("canales", () => {
  beforeAll(() => provisionChannexProperty(db, port, h.propertyId));

  it.each([
    "channel_connections",
    "channel_mappings",
    "properties",
    "ari_sync_log",
    "availability",
    "inventory_blocks",
    "rates",
    "restrictions",
  ])("sin %s no le manda nada a Channex", async (source) => {
    sent = 0;
    await cuts(source, () =>
      pushAri(failingClient(source), port, {
        propertyId: h.propertyId,
        kind: "push_delta",
        segments: [{ unitTypeIds: [h.typeId], from: h.day(1), to: h.day(2) }],
      } as Parameters<typeof pushAri>[2]),
    );
    expect(sent).toBe(0);
  });

  it("el cambio queda para reintentar, no se da por enviado", async () => {
    await db.from("outbox").delete().eq("org_id", h.orgId);
    await enqueueAriPush(
      db,
      h.orgId,
      h.propertyId,
      [h.typeId],
      h.day(1),
      h.day(2),
    );
    const r = await dispatchAriOutbox(
      failingClient("channel_connections"),
      port,
      { orgId: h.orgId, quietSeconds: 0 },
    );
    expect(r).toMatchObject({ failed: 1, skipped: 0, sent: 0 });
    const { data } = await db
      .from("outbox")
      .select("status, last_error")
      .eq("org_id", h.orgId)
      .eq("kind", "channex_ari")
      .single();
    expect(data!.status).toBe("failed");
    expect(data!.last_error).toContain("channel_connections");
  });

  it.each([
    "ical_feeds",
    "units",
    "reservation_units",
    "reservations",
    "inventory_blocks",
  ])(
    "sin %s no entrega un calendario con fechas libres de más",
    async (source) => {
      const { data: feed } = await db
        .from("ical_feeds")
        .insert({
          org_id: h.orgId,
          property_id: h.propertyId,
          unit_id: unitId,
          unit_type_id: h.typeId,
          direction: "export",
        })
        .select("id, export_token")
        .single();
      await cuts(source, () =>
        loadIcalExport(failingClient(source), feed!.export_token!),
      );
      await db.from("ical_feeds").delete().eq("id", feed!.id);
    },
  );

  it("si no puede revisar un choque de iCal, deja una tarea para mirarlo", async () => {
    const { data: feed } = await db
      .from("ical_feeds")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        unit_id: unitId,
        unit_type_id: h.typeId,
        direction: "import",
        url: "https://www.airbnb.com/calendar/ical/9.ics",
      })
      .select("id")
      .single();
    const ymd = (n: number) => h.day(n).replace(/-/g, "");
    const notices: string[] = [];
    const [r] = await syncIcalFeeds(
      failingClient("reservation_units"),
      {
        fetchCalendar: async () => ({
          ok: true,
          url: "https://www.airbnb.com/calendar/ical/9.ics",
          text: `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:z@airbnb.com\r\nDTSTART;VALUE=DATE:${ymd(70)}\r\nDTEND;VALUE=DATE:${ymd(72)}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`,
        }),
        notices: { manager: async (n) => void notices.push(n.text) },
      },
      { feedId: feed!.id },
    );
    expect(r).toMatchObject({ ok: true, inserted: 1 });
    const { data: task } = await db
      .from("tasks")
      .select("title")
      .eq("property_id", h.propertyId)
      .eq("type", "overbooking")
      .single();
    expect(task!.title).toContain("Revisar si hay doble venta en Arroyo 1");
    expect(notices[0]).toContain("no se pudo revisar");
    expect(capture).toHaveBeenCalled();
  });

  it("si no puede leer qué tipos lee de Pxsol, no borra los bloqueos guardados", async () => {
    const base = { org_id: h.orgId, property_id: h.propertyId };
    await db
      .from("properties")
      .update({ source_of_truth: "pxsol" })
      .eq("id", h.propertyId);
    const { data: conn } = await db
      .from("channel_connections")
      .insert({ ...base, provider: "pxsol", status: "active" })
      .select("id")
      .single();
    await db.from("channel_mappings").insert({
      ...base,
      connection_id: conn!.id,
      local_kind: "unit_type",
      local_id: h.typeId,
      external_id: "PX-1",
    });
    const deps = {
      readerFor: async (p: string, ids: string[]) => mockPxsolReader(p, ids),
      notices: { manager: async () => undefined },
    };
    const count = async () =>
      (
        await db
          .from("inventory_blocks")
          .select("id", { count: "exact", head: true })
          .eq("property_id", h.propertyId)
          .eq("source", "pxsol")
      ).count;
    await syncPxsol(db, deps, { propertyId: h.propertyId });
    const before = await count();
    expect(before).toBeGreaterThan(0);
    const [r] = await syncPxsol(failingClient("channel_mappings"), deps, {
      propertyId: h.propertyId,
    });
    expect(r).toMatchObject({ ok: false });
    expect(await count()).toBe(before);
  });
});

describe("vendedor", () => {
  const usage = { input_tokens: 1, output_tokens: 1 };
  const asks = (name: string, input: unknown) => ({
    stop_reason: "tool_use",
    content: [{ type: "tool_use", id: `toolu_${name}`, name, input }],
    usage,
  });
  const says = (text: string) => ({
    stop_reason: "end_turn",
    content: [{ type: "text", text }],
    usage,
  });
  let n = 0;

  async function turn(
    source: string | null,
    mode: "autopilot" | "copilot" | "shadow",
    text: string,
    replies: unknown[],
  ) {
    const thread = `lectura-${h.run}-${n++}`;
    const m = await ingestMessage(db, {
      orgId: h.orgId,
      propertyId: h.propertyId,
      isDemo: true,
      channel: "webchat",
      threadId: thread,
      identifiers: { anonymous_id: thread },
      externalId: `${thread}:1`,
      sentAt: new Date().toISOString(),
      text,
    });
    if (m.duplicate) throw new Error("mensaje repetido");
    await db
      .from("conversations")
      .update({ bot_mode_override: mode })
      .eq("id", m.conversationId);
    let calls = 0;
    const transport: Transport = async () =>
      replies[calls++] as Anthropic.Beta.BetaMessage;
    const outcome = await runSellerTurn(
      source ? failingClient(source) : db,
      m.conversationId,
      { transport, skipDelay: true },
    );
    const { data: conv } = await db
      .from("conversations")
      .select("bot_state")
      .eq("id", m.conversationId)
      .single();
    const { data: out } = await db
      .from("messages")
      .select("body, draft_status")
      .eq("conversation_id", m.conversationId)
      .eq("direction", "out");
    const { data: notice } = await db
      .from("events")
      .select("properties")
      .eq("property_id", h.propertyId)
      .eq("name", "manager_notified")
      .contains("properties", { conversation_id: m.conversationId });
    return { outcome, conv: conv!, out: out!, notice: notice!, calls };
  }
  const stay = () => ({ check_in: h.day(20), check_out: h.day(22), adults: 2 });
  const quote = () => ({
    ...stay(),
    unit_type_id: h.typeId,
    rate_plan_id: h.planId,
  });
  const PRICE = /^Te confirmo el precio en unos minutos\./;

  it.each(["channel_adjustments", "payment_price_rules"])(
    "si falla %s al cotizar, avisa que confirma el precio y pasa a una persona",
    async (source) => {
      // payment_price_rules también se lee al armar los datos del hotel: ahí ni llama a la IA.
      const r = await turn(source, "autopilot", "¿Cuánto sale para dos?", [
        asks("build_quote", quote()),
        says("Sale $ 200.000."),
      ]);
      expect(r.outcome).toMatchObject({ status: "sent", handoff: true });
      expect(r.calls).toBeLessThanOrEqual(1);
      expect(r.out).toHaveLength(1);
      expect(r.out[0]!.body).toMatch(PRICE);
      expect(r.out[0]!.body).not.toMatch(/\d/);
      expect(r.conv.bot_state).toBe("handoff_requested");
      expect(JSON.stringify(r.notice)).toContain("No se pudo leer el precio");
      expect(capture.mock.calls[0]![1]).toMatchObject({
        tags: { tipo: "lectura", tabla: source },
      });
    },
  );

  it.each(["rates", "rate_plans", "unit_types", "offers"])(
    "si al empezar falla %s, no le pregunta nada a la IA",
    async (source) => {
      const r = await turn(source, "autopilot", "Hola, ¿precio?", []);
      expect(r.calls).toBe(0);
      expect(r.out[0]!.body).toMatch(PRICE);
      expect(r.conv.bot_state).toBe("handoff_requested");
    },
  );

  it("en copiloto también le avisa; en sombra queda como borrador", async () => {
    const copilot = await turn("rates", "copilot", "Hola, ¿precio?", []);
    expect(copilot.outcome.status).toBe("sent");
    expect(copilot.out[0]!.draft_status).toBeNull();
    const shadow = await turn("rates", "shadow", "Hola, ¿precio?", []);
    expect(shadow.outcome.status).toBe("drafted");
    expect(shadow.out[0]!.draft_status).toBe("proposed");
  });

  it("le contesta en su idioma", async () => {
    const en = await turn(
      "rates",
      "autopilot",
      "Hi, how much is the cabin for two?",
      [],
    );
    expect(en.out[0]!.body).toContain("confirm the price in a few minutes");
    const pt = await turn(
      "rates",
      "autopilot",
      "Olá, quanto custa a diária para dois?",
      [],
    );
    expect(pt.out[0]!.body).toContain("Confirmo o preço em alguns minutos");
  });

  it("si no falla nada, contesta la IA como siempre", async () => {
    const r = await turn(null, "autopilot", "¿Tenés lugar?", [
      asks("check_availability", stay()),
      says("Sí, hay lugar esos días. ¿Te paso el precio?"),
    ]);
    expect(r.outcome).toMatchObject({ status: "sent", handoff: false });
    expect(r.out[0]!.body).toContain("hay lugar");
    expect(capture).not.toHaveBeenCalled();
  });
});
