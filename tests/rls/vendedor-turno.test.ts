// Turno completo del vendedor contra la base, con las respuestas de Claude escritas a mano (no
// gasta crédito). Cubre las fallas de docs/VENDEDOR-FALLAS-Y-ESTILO.md que dependen del código:
// cuándo sale el link, link vencido, dos links, doble respuesta, ráfaga, bucle, costo, avisos de
// noche y aislamiento entre hoteles.
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transport } from "@/ai/client";
import { localDate } from "@/ai/seller/compose";
import { composeFollowup } from "@/ai/seller/followup";
import { COST_CAP_MICROS, loadFacts, runSellerTurn } from "@/ai/seller/reply";
import { runSandboxTurn, sandboxHistory } from "@/ai/seller/sandbox";
import { loadAlertFacts } from "@/domain/alerts/load";
import { ingestMessage } from "@/domain/messaging/inbound";
import { createReservation } from "@/domain/pms/inventory";
import { activeHold } from "@/domain/pms/hold";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { runMorningNotices } from "@/integrations/morning-notices";
import { isNight, notifyManager } from "@/integrations/notify-manager";
import { localToUtc } from "@/lib/dates";
import { adminClient } from "../helpers/supabase";
import {
  createWebHotel,
  deleteWebHotel,
  type WebHotel,
} from "../helpers/web-hotel";

const db = adminClient();
let h: WebHotel;
let other: WebHotel;
let n = 0;

beforeAll(async () => {
  h = await createWebHotel(db);
  other = await createWebHotel(db);
});
afterAll(async () => {
  for (const x of [h, other]) if (x) await deleteWebHotel(db, x);
});

type Step = (req: Parameters<Transport>[0]) => unknown;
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

/** La API rechaza un mensaje de sistema que no viene detrás de uno del huésped. */
function assertOrder(req: Parameters<Transport>[0]) {
  req.messages.forEach((m, i) => {
    if (m.role === "system" && req.messages[i - 1]?.role !== "user")
      throw new Error("mensaje de sistema detrás de una respuesta");
  });
}

/** Resultado de la última herramienta que vio el modelo. */
function lastResult(req: Parameters<Transport>[0]): Record<string, unknown> {
  for (const m of [...req.messages].reverse())
    if (m.role === "user" && Array.isArray(m.content))
      for (const b of m.content)
        if (b.type === "tool_result")
          return JSON.parse(String(b.content)) as Record<string, unknown>;
  return {};
}

async function chat(hotel = h) {
  const thread = `turno-${hotel.run}-${n++}`;
  let conversationId = "";
  let guestId = "";
  const write = async (text: string) => {
    const m = await ingestMessage(db, {
      orgId: hotel.orgId,
      propertyId: hotel.propertyId,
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
    if (!conversationId)
      await db
        .from("conversations")
        .update({ bot_mode_override: "autopilot" })
        .eq("id", m.conversationId);
    conversationId = m.conversationId;
    guestId = m.guestId;
    return m;
  };
  const seen: Record<string, unknown>[] = [];
  const states: string[] = [];
  const turn = async (steps: Step[], opts: { trigger?: string } = {}) => {
    let i = 0;
    const transport: Transport = async (req) => {
      assertOrder(req);
      seen.push(lastResult(req));
      states.push(req.system.map((b) => b.text).join("\n"));
      const s = steps[i++];
      if (!s) throw new Error("el modelo de prueba no tiene más respuestas");
      return (await s(req)) as Anthropic.Beta.BetaMessage;
    };
    const r = await runSellerTurn(db, conversationId, {
      transport,
      skipDelay: true,
      triggerMessageId: opts.trigger,
    });
    await new Promise((ok) => setTimeout(ok, 20));
    return r;
  };
  const quotes = async () =>
    (
      await db
        .from("quotes")
        .select("id, payment_link, payment_link_expires_at, status")
        .eq("guest_id", guestId)
        .order("created_at")
    ).data!;
  return {
    write,
    turn,
    quotes,
    seen,
    states,
    get id() {
      return conversationId;
    },
    get guest() {
      return guestId;
    },
  };
}

const stay = (from: number, hotel = h) => ({
  check_in: hotel.day(from),
  check_out: hotel.day(from + 2),
  adults: 2,
  unit_type_id: hotel.typeId,
});

describe("cotización y link", () => {
  it("V-02: en el turno en que cotiza no puede sacar el link", async () => {
    const c = await chat();
    await c.write("Hola, ¿cuánto sale para dos?");
    const r = await c.turn([
      uses("build_quote", stay(20)),
      (req) =>
        uses("create_payment_link", { quote_id: lastResult(req).quote_id })(
          req,
        ),
      says("Tengo la Cabaña Arroyo, 2 noches, $ 200.000. ¿Te la reservo?"),
    ]);
    expect(r).toMatchObject({ status: "sent", handoff: false });
    expect(String(c.seen.at(-1)!.error)).toContain("este mismo turno");
    const [q] = await c.quotes();
    expect(q!.payment_link).toBeNull();
    expect(await activeHold(db, q!.id)).toBeNull();
  });

  it("V-05, V-36 y V-37: con el sí sale el link y guarda la unidad; vencido se renueva; otra cotización anula el anterior", async () => {
    const c = await chat();
    await c.write("¿Tenés para dos?");
    await c.turn([
      uses("build_quote", stay(30)),
      says("Cabaña Arroyo, 2 noches, $ 200.000. ¿Te la reservo?"),
    ]);
    const [q] = await c.quotes();
    await c.write("Dale");
    const link = (id: string): Step[] => [
      uses("create_payment_link", { quote_id: id }),
      (req) =>
        says(
          `Seña de $ 60.000: ${String(lastResult(req).url)} Queda guardada 15 minutos.`,
        )(req),
    ];
    const r = await c.turn(link(q!.id));
    expect(r.status).toBe("sent");
    expect((r as { messages: string[] }).messages.join(" ")).toContain(
      `/r/pago/${q!.id}`,
    );
    expect(c.seen.at(-1)).toMatchObject({ held_minutes: 15 });
    expect(String(c.seen.at(-1)!.summary)).toContain("Cabaña Arroyo");
    expect(await activeHold(db, q!.id)).not.toBeNull();

    // Pasan los 15 minutos sin pagar: el estado lo dice y el link se renueva.
    const past = new Date(Date.now() - 60_000).toISOString();
    await db
      .from("inventory_blocks")
      .update({ expires_at: past })
      .eq("quote_id", q!.id);
    await db
      .from("quotes")
      .update({ payment_link_expires_at: past })
      .eq("id", q!.id);
    await c.write("Uy, recién ahora puedo pagar");
    expect((await c.turn(link(q!.id))).status).toBe("sent");
    expect(c.states.at(-1)).toContain("venció, sin pago registrado");
    expect(
      Date.parse((await c.quotes())[0]!.payment_link_expires_at!),
    ).toBeGreaterThan(Date.now());

    // Cambia de fecha y acepta la nueva: queda un solo link activo.
    await c.write("Mejor la semana siguiente");
    await c.turn([
      uses("build_quote", stay(37)),
      says("Cabaña Arroyo, 2 noches, $ 200.000. ¿Te la reservo?"),
    ]);
    const second = (await c.quotes())[1]!;
    await c.write("Sí");
    await c.turn(link(second.id));
    const all = await c.quotes();
    expect(all.map((x) => Boolean(x.payment_link))).toEqual([false, true]);
    expect(await activeHold(db, q!.id)).toBeNull();
    expect(await activeHold(db, second.id)).not.toBeNull();
  });

  it("V-01: si el lugar se ocupó, no hay link", async () => {
    const c = await chat();
    await c.write("¿Tenés para dos?");
    await c.turn([
      uses("build_quote", stay(50)),
      says("Cabaña Arroyo, $ 200.000. ¿Te la reservo?"),
    ]);
    const [q] = await c.quotes();
    const { data: unit } = await db
      .from("units")
      .select("id")
      .eq("property_id", h.propertyId)
      .limit(1)
      .single();
    const { error } = await db.from("inventory_blocks").insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      unit_type_id: h.typeId,
      unit_id: unit!.id,
      starts_on: h.day(50),
      ends_on: h.day(52),
      source: "manual",
    });
    expect(error).toBeNull();
    await c.write("Dale");
    await c.turn([
      uses("create_payment_link", { quote_id: q!.id }),
      says("Ese lugar se ocupó recién. ¿Te sirve la semana siguiente?"),
    ]);
    expect(String(c.seen.at(-1)!.error)).toContain("se ocupó recién");
    expect((await c.quotes())[0]!.payment_link).toBeNull();
  });

  it("un link de pago que no sale de la herramienta no se manda", async () => {
    const c = await chat();
    await c.write("Pasame el link");
    const bad = says("Acá va: https://full-house.test/r/pago/inventado");
    const r = await c.turn([bad, bad]);
    expect(r).toMatchObject({ status: "drafted" });
  });
});

describe("una sola respuesta", () => {
  it("V-06: si escribió otra cosa mientras se armaba la respuesta, ese turno no sale ni deja cotización", async () => {
    const c = await chat();
    await c.write("¿Tenés para dos?");
    const r = await c.turn([
      uses("build_quote", stay(60)),
      async () => {
        await c.write("Perdón, somos tres");
        return says("Cabaña Arroyo, $ 200.000. ¿Te la reservo?")(
          {} as Parameters<Transport>[0],
        );
      },
    ]);
    expect(r).toEqual({ status: "skipped", reason: "superseded" });
    expect(await c.quotes()).toHaveLength(0);
  });

  it("V-45: si contestó una persona mientras tanto, el bot se calla", async () => {
    const c = await chat();
    await c.write("Hola");
    const r = await c.turn([
      async (req) => {
        await db.from("messages").insert({
          org_id: h.orgId,
          conversation_id: c.id,
          direction: "out",
          sender_type: "human",
          body: "Hola, soy Marta",
          status: "sent",
        });
        await db
          .from("conversations")
          .update({ bot_state: "paused_by_human" })
          .eq("id", c.id);
        return says("Hola, ¿para qué fechas?")(req);
      },
    ]);
    expect(r).toEqual({ status: "skipped", reason: "superseded" });
    await c.write("Gracias Marta");
    expect(await c.turn([])).toEqual({ status: "skipped", reason: "mode_off" });
  });

  it("V-60: tres mensajes iguales seguidos frenan al bot y avisan", async () => {
    const c = await chat();
    for (let i = 0; i < 3; i++) await c.write("Gracias por su mensaje");
    expect(await c.turn([])).toEqual({ status: "skipped", reason: "loop" });
    const { data } = await db
      .from("conversations")
      .select("bot_state")
      .eq("id", c.id)
      .single();
    expect(data!.bot_state).toBe("handoff_requested");
  });

  it("V-61: con el tope de costo de la charla, sigue una persona", async () => {
    const c = await chat();
    await c.write("Hola");
    await db.from("ai_runs").insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      conversation_id: c.id,
      purpose: "seller_reply",
      model: "prueba",
      cost_micros: COST_CAP_MICROS,
    });
    expect(await c.turn([])).toEqual({ status: "skipped", reason: "cost_cap" });
  });
});

describe("estado que ve el vendedor", () => {
  it("V-46: con reserva vigente pasa a modo estadía", async () => {
    const c = await chat();
    await c.write("¿A qué hora es la salida?");
    const res = await createReservation(
      db,
      {
        propertyId: h.propertyId,
        unitTypeId: h.typeId,
        guestId: c.guest,
        checkIn: h.day(70),
        checkOut: h.day(72),
        channel: "direct_phone",
        status: "confirmed",
        adults: 2,
        isDemo: true,
      },
      { source: "system" },
    );
    expect(res.ok).toBe(true);
    await c.turn([says("La salida es a las 10.")]);
    expect(c.states.at(-1)).toMatch(/Reserva vigente: sí, Cabaña Arroyo/);
  });

  it("V-56: nunca mezcla datos ni cotizaciones de otro hotel", async () => {
    const a = await chat();
    await a.write("Hola");
    const b = await chat(other);
    await b.write("Hola");
    await b.turn([
      uses("build_quote", stay(20, other)),
      says("$ 200.000. ¿Te la reservo?"),
    ]);
    const [foreign] = await b.quotes();
    await a.turn([
      uses("create_payment_link", { quote_id: foreign!.id }),
      uses("build_quote", { ...stay(25), unit_type_id: other.typeId }),
      says("¿Para qué fechas?"),
    ]);
    expect(a.states[0]).toContain(h.name);
    expect(a.states[0]).not.toContain(other.name);
    expect(a.states[0]).not.toContain(other.typeId);
    expect(String(a.seen.at(-2)!.error)).toContain("Cotización desconocida");
    expect(a.seen.at(-1)!.error).toBeTruthy();
    expect(await a.quotes()).toHaveLength(0);
  });
});

describe("V-47: avisos de noche", () => {
  const TZ = "America/Argentina/Buenos_Aires";
  it("de 22 a 8 es de noche en la hora del hotel", () => {
    const at = (t: string) => isNight(localToUtc("2026-12-20", t, TZ), TZ);
    expect([
      at("21:59"),
      at("22:00"),
      at("03:00"),
      at("07:59"),
      at("08:00"),
    ]).toEqual([false, true, true, true, false]);
  });
  it("lo que puede esperar sale junto a la mañana, una sola vez", async () => {
    const night = localToUtc(other.today, "03:00", TZ);
    for (const text of ["Ana pide factura", "Beto pide una persona"])
      await notifyManager(db, {
        orgId: other.orgId,
        propertyId: other.propertyId,
        conversationId: null,
        guestId: null,
        kind: "handoff",
        managerPhone: "+5493515551234",
        text,
        canWait: { now: night, timezone: TZ },
      });
    const list = async () =>
      (
        await db
          .from("events")
          .select("properties")
          .eq("property_id", other.propertyId)
          .eq("name", "manager_notified")
      ).data!.map((e) => e.properties as Record<string, unknown>);
    expect((await list()).filter((p) => p.deferred)).toHaveLength(2);
    // Se mira desde las 8.10 de mañana si hoy ya pasó esa hora, para que los avisos queden antes.
    const day =
      new Date(Date.now()).getUTCHours() >= 11 ? other.day(1) : other.today;
    const morning = localToUtc(day, "08:10", TZ);
    await db
      .from("events")
      .update({
        occurred_at: new Date(morning.getTime() - 5 * 3_600_000).toISOString(),
      })
      .eq("property_id", other.propertyId)
      .eq("name", "manager_notified");
    await runMorningNotices(db, morning);
    const digest = (await list()).filter((p) => p.digest);
    expect(digest).toHaveLength(1);
    expect(String(digest[0]!.text)).toContain(
      "Ana pide factura | Beto pide una persona",
    );
  });
});

describe("reglas que salieron de chats reales", () => {
  const config = (hotel: object) =>
    db
      .from("properties")
      .update({ settings: { bot: hotel } as never })
      .eq("id", other.propertyId)
      .throwOnError();

  it("V-73 y M-03: el total de dos partes lo suma la herramienta", async () => {
    const c = await chat();
    await c.write("Dos noches y después otras dos");
    await c.turn([
      uses("build_quote", stay(20)),
      uses("build_quote", stay(24)),
      says("Son las dos partes. ¿Te sirve así?"),
    ]);
    expect(c.seen[1]).not.toHaveProperty("together_total");
    const cents = (v: unknown) => Number(String(v).replace(/\D/g, ""));
    expect(cents(c.seen[2]!.together_total)).toBe(
      cents(c.seen[1]!.total) + cents(c.seen[2]!.total),
    );
  });

  it("M-07: con edad mínima cargada no cotiza para chicos más chicos", async () => {
    await config({ hotel: { min_guest_age: 15 } });
    try {
      const c = await chat(other);
      await c.write("Somos 2 y un nene");
      const s = { ...stay(20, other), children: 1 };
      await c.turn([
        uses("check_availability", s),
        uses("build_quote", { ...s, children_ages: [10] }),
        says("Recibimos huéspedes desde los 15 años, esta vez no se puede."),
      ]);
      expect(String(c.seen[1]!.error)).toContain("Preguntá las edades");
      expect(String(c.seen[2]!.error)).toContain("esta vez no se puede");
      expect(await c.quotes()).toHaveLength(0);
    } finally {
      await config({});
    }
  });

  it("M-13: el precio por medio de pago sale de lo cargado y la seña no cambia", async () => {
    await db
      .from("payment_price_rules")
      .insert({
        org_id: other.orgId,
        property_id: other.propertyId,
        method: "cash",
        adjustment_pct: -10,
      })
      .throwOnError();
    const c = await chat(other);
    await c.write("¿Hay descuento en efectivo?");
    await c.turn([
      uses("build_quote", stay(30, other)),
      says("En efectivo te queda más bajo. ¿Te la reservo?"),
    ]);
    const cents = (v: unknown) => Number(String(v).replace(/\D/g, ""));
    const seen = c.seen[1]!;
    const options = seen.payment_options as { method: string; total: string }[];
    const cash = options.find((o) => o.method === "efectivo")!;
    expect(cents(cash.total)).toBe(cents(seen.total) * 0.9);
    expect(cents(seen.deposit)).toBe(cents(seen.total) * 0.3);
    expect(c.states[0]).toContain("efectivo: 10% menos sobre el total");
  });

  it("R-13: la llamada perdida queda como tarea urgente, una sola", async () => {
    const c = await chat();
    await c.write("Llamada perdida");
    const note = { kind: "call", text: "Llamó y no escribió nada más" };
    await c.turn([
      uses("note_for_team", note),
      uses("note_for_team", note),
      says("El equipo ya sabe que querés hablar. ¿Para qué fechas sería?"),
    ]);
    const { data } = await db
      .from("tasks")
      .select("title, priority")
      .eq("property_id", h.propertyId)
      .eq("title", "Quiere hablar por teléfono")
      .throwOnError();
    expect(data).toEqual([
      { title: "Quiere hablar por teléfono", priority: "high" },
    ]);
  });

  it("M-04: el seguimiento sale a la hora que acordó, y no se promete más allá de 23 horas", async () => {
    const tz = "America/Argentina/Buenos_Aires";
    // Primera hora en punto que entra en el horario de 9 a 21.
    let at = new Date(Date.now() + 3 * 3_600_000);
    const hour = (d: Date) =>
      Number(
        new Intl.DateTimeFormat("en-GB", {
          timeZone: tz,
          hour: "2-digit",
          hour12: false,
        }).format(d),
      );
    while (hour(at) < 9 || hour(at) >= 21)
      at = new Date(at.getTime() + 3_600_000);
    const date = localDate(at, tz);
    const c = await chat();
    await c.write("Lo hablo con mi señora");
    await c.turn([
      uses("agree_followup", {
        date: localDate(new Date(Date.now() + 3 * 86_400_000), tz),
        hour: 11,
      }),
      uses("agree_followup", { date, hour: hour(at) }),
      says("Dale, te escribo a esa hora."),
    ]);
    expect(String(c.seen[1]!.error)).toContain("23 horas");
    expect(c.seen[2]).toMatchObject({ ok: true });
    const { data } = await db
      .from("quote_followups")
      .select("step, due_at")
      .eq("conversation_id", c.id)
      .eq("step", "first")
      .throwOnError();
    expect(data).toHaveLength(1);
    expect(new Date(data![0]!.due_at)).toEqual(
      localToUtc(date, `${String(hour(at)).padStart(2, "0")}:00`, tz),
    );
  });

  it("V-80: si nadie contestó el último mensaje en una hora, hay aviso; cuando se contesta, se va", async () => {
    const now = new Date();
    const waiting = async () =>
      (await loadAlertFacts(db, h.propertyId, now)).waiting;
    const c = await chat();
    await c.write("Hola???");
    const before = await waiting();
    await db
      .from("conversations")
      .update({
        last_inbound_at: new Date(now.getTime() - 2 * 3_600_000).toISOString(),
      })
      .eq("id", c.id)
      .throwOnError();
    expect(await waiting()).toBe(before + 1);
    await c.turn([says("¡Hola! ¿Para qué fechas y cuántas personas?")]);
    expect(await waiting()).toBe(before);
  });
});

describe("Probar como huésped", () => {
  it("cotiza y arma el link con datos reales y no guarda nada", async () => {
    const { data: property } = await db
      .from("properties")
      .select("id, org_id, name, city, timezone, currency, is_demo")
      .eq("id", h.propertyId)
      .single();
    const count = async () => {
      const [q, m, b] = await Promise.all([
        db
          .from("quotes")
          .select("id", { count: "exact", head: true })
          .eq("property_id", h.propertyId),
        db
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("org_id", h.orgId),
        db
          .from("inventory_blocks")
          .select("id", { count: "exact", head: true })
          .eq("property_id", h.propertyId),
      ]);
      return [q.count, m.count, b.count];
    };
    const before = await count();
    const script = (steps: Step[]): Transport => {
      let i = 0;
      return async (req) => {
        assertOrder(req);
        return (await steps[i++]!(req)) as Anthropic.Beta.BetaMessage;
      };
    };
    const base = {
      property: property!,
      settings: {
        ...botSettingsFrom(null),
        after_quote_note: "El saldo se paga al llegar.",
      },
    };
    const first = await runSandboxTurn(db, {
      ...base,
      turns: [{ from: "guest", text: "¿Para dos?" }],
      known: [],
      transport: script([
        uses("build_quote", stay(80)),
        says("Cabaña Arroyo, 2 noches, $ 200.000.\n\n¿Te la reservo?"),
      ]),
    });
    expect(first.messages).toEqual([
      "Cabaña Arroyo, 2 noches, *$ 200.000*.\nEl saldo se paga al llegar.",
      "¿Te la reservo?",
    ]);
    expect(first.known).toHaveLength(1);
    const second = await runSandboxTurn(db, {
      ...base,
      turns: [
        { from: "guest", text: "¿Para dos?" },
        { from: "hotel", text: first.messages.join("\n") },
        { from: "guest", text: "Dale" },
      ],
      known: first.known,
      transport: script([
        uses("create_payment_link", { quote_id: first.known[0]!.id }),
        (req) => says(`Seña: ${String(lastResult(req).url)}`)(req),
      ]),
    });
    expect(second.messages[0]).toContain("/r/pago/prueba");
    expect(await count()).toEqual(before);
  });

  it("una respuesta que no pasa el filtro se reescribe, y el seguimiento sale", async () => {
    const { data: property } = await db
      .from("properties")
      .select("id, org_id, name, city, timezone, currency, is_demo")
      .eq("id", h.propertyId)
      .single();
    const settings = botSettingsFrom(null);
    const steps: Step[] = [
      says("¡Excelente pregunta! No dudes en consultar."),
      says("¿Para qué fechas y cuántas personas?"),
      says("¿Pudiste ver las fechas?"),
    ];
    const transport: Transport = async (req) => {
      assertOrder(req);
      return (await steps.shift()!(req)) as Anthropic.Beta.BetaMessage;
    };
    const r = await runSandboxTurn(db, {
      property: property!,
      settings,
      turns: [{ from: "guest", text: "Hola" }],
      known: [],
      transport,
    });
    expect(r.messages).toEqual(["¿Para qué fechas y cuántas personas?"]);
    const now = new Date();
    const text = await composeFollowup(
      {
        db,
        orgId: h.orgId,
        propertyId: h.propertyId,
        conversationId: null,
        guestId: null,
        opportunityId: null,
        currency: "ARS",
        timezone: property!.timezone,
        settings,
        now,
        sandbox: true,
      },
      {
        step: "first",
        facts: await loadFacts(
          db,
          property!,
          "whatsapp",
          settings,
          localDate(now, property!.timezone),
        ),
        messages: sandboxHistory([
          { from: "guest", text: "Hola" },
          { from: "hotel", text: r.messages[0]! },
        ]),
        guest: "sin nombre",
        offer: {
          text: "Todavía no se le cotizó nada.",
          total: null,
          quoteId: null,
        },
        hoursSinceGuest: 4,
        transport,
      },
    );
    expect(text).toBe("¿Pudiste ver las fechas?");
  });

  // Lo encontramos el 25/12/2026 en la demo: con tarifas hasta el 12/3, decía "no hay lugar" para el 16/3.
  it("con lugar pero sin tarifa cargada no dice que no hay lugar: avisa al equipo", async () => {
    const c = await chat();
    await c.write("Hola, ¿tienen lugar para dos?");
    const far = localDate(
      new Date(Date.now() + 400 * 86_400_000),
      "America/Argentina/Buenos_Aires",
    );
    const stay = {
      check_in: far,
      check_out: localDate(
        new Date(Date.now() + 402 * 86_400_000),
        "America/Argentina/Buenos_Aires",
      ),
      adults: 2,
    };
    const r = await c.turn([
      uses("check_availability", stay),
      uses("nearest_alternatives", stay),
      says("Déjame confirmarte el precio de esas fechas y te escribo."),
    ]);
    for (const seen of c.seen.slice(1)) {
      expect(seen).toMatchObject({ handed_off: true });
      expect(seen.note).toMatch(/^Hay lugar, pero falta el precio/);
      expect(seen).not.toHaveProperty("alternatives");
    }
    expect(r).toMatchObject({ handoff: true });
  });
});
