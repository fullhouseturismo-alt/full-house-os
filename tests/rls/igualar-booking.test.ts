// Igualar a Booking de punta a punta contra la base, con las respuestas de Claude escritas a mano
// (no gasta crédito): qué se iguala, qué pasa a una persona, que el límite nunca le llega al
// vendedor, el registro con la captura, el aviso al dueño y el aislamiento entre hoteles.
import type Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transport } from "@/ai/client";
import { runSellerTurn } from "@/ai/seller/reply";
import { loadAlerts } from "@/domain/alerts/load";
import { ingestMessage } from "@/domain/messaging/inbound";
import type { Capture } from "@/domain/sales/price-match";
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
let h: WebHotel;
let other: WebHotel;
let owner: TestUser;
let stranger: TestUser;
let n = 0;
const files: string[] = [];

/** Cotiza $ 200.000 las dos noches: con 20% y 4%, el límite es $ 166.666,67. */
const NORMAL = 200_000_00;
const FEES = { booking_commission_pct: 20, mp_fee_pct: 4 };
const setHotel = (hotel: object) =>
  db
    .from("properties")
    .update({ settings: { bot: { hotel } } as never })
    .eq("id", h.propertyId)
    .throwOnError();

beforeAll(async () => {
  [h, other] = [await createWebHotel(db), await createWebHotel(db)];
  await setHotel(FEES);
  [owner, stranger] = [
    await createTestUser(db, "igualar-dueno"),
    await createTestUser(db, "igualar-otro"),
  ];
  await db
    .from("memberships")
    .insert([
      { org_id: h.orgId, user_id: owner.id, role: "owner" },
      { org_id: other.orgId, user_id: stranger.id, role: "owner" },
    ])
    .throwOnError();
});
afterAll(async () => {
  if (files.length) await db.storage.from("media").remove(files);
  await deleteTestUsers(db, [owner, stranger].filter(Boolean));
  for (const x of [h, other]) if (x) await deleteWebHotel(db, x);
});

type Req = Parameters<Transport>[0];
type Step = (req: Req) => unknown;
const reply = (content: unknown[], stop: string) => ({
  id: "msg",
  type: "message",
  role: "assistant",
  model: "prueba",
  content,
  stop_reason: stop,
  usage: { input_tokens: 10, output_tokens: 10 },
});
const says =
  (text: string): Step =>
  () =>
    reply([{ type: "text", text }], "end_turn");
const uses =
  (name: string, input: unknown): Step =>
  () =>
    reply([{ type: "tool_use", id: `t${n++}`, name, input }], "tool_use");

const dm = (iso: string) => iso.split("-").reverse().join("/");
const capture = (from: number, over: Partial<Capture> = {}): Capture => ({
  kind: "stay_price",
  portal: "booking",
  hotel: h.name,
  unit: "Cabaña Arroyo",
  check_in: dm(h.day(from)),
  check_out: dm(h.day(from + 2)),
  adults: 2,
  children: 0,
  people: null,
  currency: "ARS",
  total: 180_000,
  refundable: "unknown",
  ...over,
});

async function chat() {
  const thread = `igualar-${h.run}-${n++}`;
  let id = "";
  let guest = "";
  /** Todo lo que vio el vendedor (no quien lee la captura). */
  const prompts: string[] = [];
  const write = async (text: string, image?: "ok" | "rota") => {
    const m = await ingestMessage(db, {
      orgId: h.orgId,
      propertyId: h.propertyId,
      isDemo: true,
      channel: "webchat",
      threadId: thread,
      identifiers: { anonymous_id: thread },
      profileName: "Lucía Prueba",
      externalId: `${thread}:${n++}`,
      sentAt: new Date().toISOString(),
      text,
    });
    if (m.duplicate) throw new Error("mensaje repetido");
    [id, guest] = [m.conversationId, m.guestId];
    await db
      .from("conversations")
      .update({ bot_mode_override: "autopilot" })
      .eq("id", id)
      .throwOnError();
    if (!image) return;
    const path = `${h.orgId}/${h.propertyId}/${thread}-${n++}.png`;
    if (image === "ok") {
      const png = await sharp({
        create: { width: 8, height: 8, channels: 3, background: "#fff" },
      })
        .png()
        .toBuffer();
      const up = await db.storage
        .from("media")
        .upload(path, png, { contentType: "image/png" });
      if (up.error) throw up.error;
      files.push(path);
    }
    await db
      .from("messages")
      .update({ media_type: "image", media_path: path })
      .eq("conversation_id", id)
      .eq("direction", "in")
      .eq("body", text)
      .throwOnError();
  };
  const results: Record<string, unknown>[] = [];
  const turn = async (steps: Step[]) => {
    let i = 0;
    const transport: Transport = async (req) => {
      if (req.tools) {
        prompts.push(JSON.stringify([req.system, req.messages]));
        const last = req.messages.at(-1);
        if (last && Array.isArray(last.content))
          for (const b of last.content)
            if (b.type === "tool_result")
              results.push(JSON.parse(String(b.content)));
      }
      const s = steps[i++];
      if (!s) throw new Error("el modelo de prueba no tiene más respuestas");
      return (await s(req)) as Anthropic.Beta.BetaMessage;
    };
    return runSellerTurn(db, id, { transport, skipDelay: true });
  };
  const quotes = async () =>
    (
      await db
        .from("quotes")
        .select("id, total_cents, deposit_cents, payment_link, payment_options")
        .eq("guest_id", guest)
        .order("created_at")
        .throwOnError()
    ).data!;
  const matches = async () =>
    (
      await db
        .from("price_matches")
        .select("*, messages(media_path)")
        .eq("conversation_id", id)
        .throwOnError()
    ).data!;
  /** Cotiza y después manda la captura; el vendedor la revisa. */
  const compare = async (
    from: number,
    seen: Capture | Step,
    text = "En Booking está más barato",
    image: "ok" | "rota" = "ok",
  ) => {
    await write("¿Tenés para dos?");
    await turn([
      uses("build_quote", {
        check_in: h.day(from),
        check_out: h.day(from + 2),
        adults: 2,
        unit_type_id: h.typeId,
      }),
      says("Cabaña Arroyo, 2 noches, $ 200.000. ¿Te la reservo?"),
    ]);
    const [q] = await quotes();
    await write(text, image);
    const r = await turn([
      uses("match_booking_price", { quote_id: q!.id }),
      ...(image === "ok"
        ? [typeof seen === "function" ? seen : says(JSON.stringify(seen))]
        : []),
      says("Listo, lo vemos. ¿Te la reservo?"),
    ]);
    return { r, result: results.at(-1)!, normal: q! };
  };
  return {
    write,
    turn,
    quotes,
    matches,
    compare,
    results,
    prompts,
    get id() {
      return id;
    },
  };
}

const state = async (id: string) =>
  (await db.from("conversations").select("bot_state").eq("id", id).single())
    .data!.bot_state;

describe("se iguala", () => {
  it("por encima del límite: precio, seña, registro con la captura y link con el total igualado", async () => {
    const c = await chat();
    const { r, result } = await c.compare(20, capture(20));
    expect(r).toMatchObject({ status: "sent", handoff: false });
    expect(result).toMatchObject({ matched: true });
    expect(String(result.total)).toMatch(/180\.000/);
    expect(result).not.toHaveProperty("non_refundable");
    const [, matched] = await c.quotes();
    expect(matched).toMatchObject({
      total_cents: 180_000_00,
      deposit_cents: 54_000_00,
      payment_options: [],
    });
    const [row] = await c.matches();
    expect(row).toMatchObject({
      outcome: "matched",
      normal_cents: NORMAL,
      booking_cents: 180_000_00,
      discount_cents: 20_000_00,
      limit_cents: 166_666_67,
      quote_id: matched!.id,
    });
    expect(row!.messages!.media_path).toMatch(/\.png$/);
    // El límite no le llega nunca al vendedor.
    expect(c.prompts.join()).not.toMatch(
      /166\.?666|comisi[oó]n que|booking_commission/,
    );

    await c.write("Dale");
    await c.turn([
      uses("create_payment_link", { quote_id: matched!.id }),
      (req) => {
        const last = JSON.stringify(req.messages.at(-1));
        const url = /https?:[^"\\]+\/r\/pago\/[\w-]+/.exec(last)![0];
        return says(`La seña es de $ 54.000: ${url}`)(req);
      },
    ]);
    expect(String(c.results.at(-1)!.deposit)).toMatch(/54\.000/);
    expect(c.prompts.at(-1)).toContain("precio de Booking ya igualado");
  });

  it("justo en el límite iguala y un peso menos pasa a una persona", async () => {
    // Con 20% y 0% el límite es redondo: $ 160.000.
    await setHotel({ ...FEES, mp_fee_pct: 0 });
    try {
      const a = await chat();
      const at = await a.compare(24, capture(24, { total: 160_000 }));
      expect(at.result).toMatchObject({ matched: true });
      const b = await chat();
      const under = await b.compare(24, capture(24, { total: 159_999 }));
      expect(under.result).toMatchObject({ matched: false, handed_off: true });
      expect(await state(b.id)).toBe("handoff_requested");
    } finally {
      await setHotel(FEES);
    }
  });

  it("no reembolsable: iguala y le pide aclarar nuestra política", async () => {
    const c = await chat();
    const { result } = await c.compare(28, capture(28, { refundable: "no" }));
    expect(result).toMatchObject({ matched: true });
    expect(String(result.non_refundable)).toContain("política de cancelación");
    expect((await c.matches())[0]!.refundable).toBe(false);
  });
});

describe("no se iguala y pasa a una persona", () => {
  const derived = async (
    from: number,
    seen: Capture | Step,
    outcome: string,
    image?: "rota",
  ) => {
    const c = await chat();
    const { r, result } = await c.compare(from, seen, undefined, image);
    expect(r).toMatchObject({ status: "sent", handoff: true });
    expect(result).toMatchObject({ matched: false, handed_off: true });
    expect(String(result.note)).toContain("lo consultás con el equipo");
    expect(c.prompts.join()).not.toMatch(/166\.?666/);
    expect(await state(c.id)).toBe("handoff_requested");
    expect(await c.quotes()).toHaveLength(1);
    const rows = await c.matches();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome, discount_cents: 0 });
    return { c, row: rows[0]! };
  };
  it("por debajo del límite", async () => {
    const { row } = await derived(
      32,
      capture(32, { total: 166_666 }),
      "below_limit",
    );
    expect(row.booking_cents).toBe(166_666_00);
  });
  it("otras fechas", async () => {
    const { row } = await derived(32, capture(33), "mismatch");
    expect(row.detail).toContain("otras fechas");
  });
  it("otra unidad", async () => {
    await derived(32, capture(32, { unit: "Cabaña Bosque" }), "mismatch");
  });
  it("no se lee el precio, la imagen no se abre o falla la lectura", async () => {
    await derived(36, capture(36, { total: null }), "unreadable");
    await derived(36, capture(36), "unreadable", "rota");
    await derived(
      36,
      () => {
        throw new Error("la API no contesta");
      },
      "unreadable",
    );
  });
  it("sin comisiones cargadas, o con la opción de no igualar", async () => {
    try {
      await setHotel({ booking_commission_pct: 20 });
      const { row } = await derived(40, capture(40), "no_fees");
      expect(row.limit_cents).toBeNull();
      await setHotel({ ...FEES, booking_rule: "derive" });
      await derived(44, capture(44), "rule");
    } finally {
      await setHotel(FEES);
    }
  });
});

describe("casos sin nada que igualar", () => {
  it("sin captura la pide; una foto de otra cosa no cuenta como captura", async () => {
    const c = await chat();
    await c.write("¿Tenés para dos?");
    await c.turn([
      uses("build_quote", {
        check_in: h.day(48),
        check_out: h.day(50),
        adults: 2,
        unit_type_id: h.typeId,
      }),
      says("Cabaña Arroyo, 2 noches, $ 200.000. ¿Te la reservo?"),
    ]);
    const [q] = await c.quotes();
    await c.write("En Booking me sale 150 mil");
    const r = await c.turn([
      uses("match_booking_price", { quote_id: q!.id }),
      says("¿Me mandás una captura?"),
    ]);
    expect(r).toMatchObject({ handoff: false });
    expect(c.results.at(-1)).toMatchObject({ need_capture: true });
    await c.write("Mirá mi perro", "ok");
    await c.turn([
      uses("match_booking_price", { quote_id: q!.id }),
      says(JSON.stringify(capture(48, { kind: "other" }))),
      says("¡Qué lindo! ¿Me mandás la captura de Booking?"),
    ]);
    expect(c.results.at(-1)).toMatchObject({ need_capture: true });
    expect(await c.matches()).toHaveLength(0);
  });

  it("si Booking no está más barato lo dice, sin registrar un descuento", async () => {
    const c = await chat();
    const { result } = await c.compare(52, capture(52, { total: 210_000 }));
    expect(String(result.our_total)).toMatch(/200\.000/);
    expect(await c.matches()).toHaveLength(0);
  });

  it("si escribió otra cosa mientras tanto, no queda ni la cotización ni el registro", async () => {
    const c = await chat();
    const { r } = await c.compare(56, async (req) => {
      await c.write("Perdón, era otra fecha");
      return says(JSON.stringify(capture(56)))(req);
    });
    expect(r).toEqual({ status: "skipped", reason: "superseded" });
    expect(await c.matches()).toHaveLength(0);
    expect(await c.quotes()).toHaveLength(1);
  });

  it("no iguala sobre lo ya igualado: el límite sale siempre del precio normal", async () => {
    const c = await chat();
    await c.compare(60, capture(60));
    const matched = (await c.quotes())[1]!;
    await c.write("Ahora me aparece todavía más barato", "ok");
    await c.turn([
      uses("match_booking_price", { quote_id: matched.id }),
      says(JSON.stringify(capture(60, { total: 160_000 }))),
      says("Lo consulto con el equipo."),
    ]);
    expect(c.results.at(-1)).toMatchObject({
      matched: false,
      handed_off: true,
    });
    expect((await c.matches()).map((m) => m.normal_cents)).toEqual([
      NORMAL,
      NORMAL,
    ]);
  });
});

describe("aviso y permisos", () => {
  it("dos huéspedes con las mismas fechas: aviso para el dueño; uno solo, no", async () => {
    const mine = async () =>
      (await loadAlerts(db, h.propertyId)).active.filter(
        (a) => a.key === `booking_price:${h.day(66)}:${h.day(68)}`,
      );
    await (await chat()).compare(66, capture(66));
    expect(await mine()).toHaveLength(0);
    await (await chat()).compare(66, capture(66, { total: 150_000 }));
    const [alert] = await mine();
    expect(alert!.title).toContain(
      "Booking está más barato que tu precio directo",
    );
    expect(alert!.confidence).toBe("proxy");
  });

  it("el dueño ve lo suyo, otro hotel no, y desde el panel nadie lo retoca", async () => {
    const seen = async (u: TestUser) =>
      (
        await u.client
          .from("price_matches")
          .select("id")
          .eq("property_id", h.propertyId)
      ).data ?? [];
    const own = await seen(owner);
    expect(own.length).toBeGreaterThan(0);
    expect(await seen(stranger)).toHaveLength(0);
    const { error } = await owner.client
      .from("price_matches")
      .update({ detail: "x" })
      .eq("id", own[0]!.id);
    expect(error?.code).toBe("42501");
  });
});
