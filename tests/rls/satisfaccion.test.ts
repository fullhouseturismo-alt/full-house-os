// Satisfacción contra la base: pulso por WhatsApp de punta a punta, encuesta única, a quién se le pide la
// reseña, lectura por tema (con Claude simulado, también cuando devuelve algo mal armado) y aislamiento.
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transport } from "@/ai/client";
import { readFeedback } from "@/ai/feedback/read";
import { requestContact } from "@/domain/contact";
import { SatisfactionData } from "@/domain/satisfaction/map";
import { saveSurvey, surveyAnswer } from "@/domain/satisfaction/survey";
import { runJourneys, type StepLog } from "@/integrations/journeys";
import { processWhatsAppPayload } from "@/integrations/whatsapp/process";
import { seedInHouse, type TestStay } from "../helpers/stay";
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
import { textPayload } from "../helpers/whatsapp-payloads";

const db = adminClient();
const MIN = 60_000;
const REVIEW = "https://g.page/r/prueba/review";
const PHONE = `5493515${String(Date.now()).slice(-6)}`;
let h: WebHotel;
let other: WebHotel;
let s: TestStay;
let conversationId: string;
let pid: string;
let angryId: string;
const users: Record<string, TestUser> = {};

const refOf = (x: TestStay) => ({
  orgId: h.orgId,
  propertyId: h.propertyId,
  reservationId: x.reservationId,
  guestId: x.guestId,
  unitId: x.unitId,
});
const say = (text: string) =>
  processWhatsAppPayload(
    db,
    textPayload({
      pid,
      wamid: `wamid.sat.${crypto.randomUUID()}`,
      from: PHONE,
      name: "Paula Giménez",
      text,
    }),
  );
const lastOut = async () =>
  (
    await db
      .from("messages")
      .select("body, meta")
      .eq("conversation_id", conversationId)
      .eq("direction", "out")
      .order("sent_at", { ascending: false })
      .limit(1)
      .single()
  ).data!;
const log = async (reservationId: string) =>
  (
    await db
      .from("journey_runs")
      .select("log")
      .eq("reservation_id", reservationId)
      .single()
  ).data!.log as unknown as StepLog[];

/** Claude simulado: contesta lo que diga `answer` según el pedido. */
const claude = (answer: (prompt: string) => unknown) => {
  const calls: string[] = [];
  const transport: Transport = async (req) => {
    const prompt = String(req.messages[0]!.content);
    calls.push(prompt);
    const out = answer(prompt);
    return {
      id: "msg",
      type: "message",
      role: "assistant",
      model: req.model,
      stop_reason: "end_turn",
      stop_sequence: null,
      content: [
        {
          type: "text",
          text: typeof out === "string" ? out : JSON.stringify(out),
          citations: null,
        },
      ],
      usage: { input_tokens: 10, output_tokens: 10 },
    } as unknown as Anthropic.Beta.BetaMessage;
  };
  return { transport, calls };
};
const item = (o: object) => ({
  text: 1,
  aspect: "desayuno",
  sentiment: -1,
  severity: "medium",
  quote: "el desayuno pobre",
  stage: "estadia",
  ...o,
});
const property = () => ({ id: h.propertyId, orgId: h.orgId });
const pending = async () =>
  (
    await db
      .rpc("pending_feedback", { p_property_id: h.propertyId })
      .throwOnError()
  ).data!;

beforeAll(async () => {
  [h, other] = await Promise.all([createWebHotel(db), createWebHotel(db)]);
  pid = `sim-sat-${h.run}`;
  await db
    .from("integrations")
    .insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      provider: "whatsapp",
      status: "active",
      external_ids: { phone_number_id: pid, mode: "mock" },
    })
    .throwOnError();
  const { data: p } = await db
    .from("properties")
    .select("settings")
    .eq("id", h.propertyId)
    .single();
  await db
    .from("properties")
    .update({
      settings: {
        ...(p!.settings as object),
        satisfaction: { review_url: REVIEW },
      },
    })
    .eq("id", h.propertyId)
    .throwOnError();
  s = await seedInHouse(db, h);
  const at = new Date(Date.now() - 5 * MIN).toISOString();
  await db
    .from("guests")
    .update({ phone_e164: `+${PHONE}` })
    .eq("id", s.guestId)
    .throwOnError();
  await db
    .from("guest_identities")
    .insert([
      {
        org_id: h.orgId,
        guest_id: s.guestId,
        kind: "wa_id",
        value: PHONE,
        value_hash: createHash("sha256").update(PHONE).digest("hex"),
      },
    ])
    .throwOnError();
  await db
    .from("reservations")
    .update({ checked_in_at: at })
    .eq("id", s.reservationId)
    .throwOnError();
  await say("Hola, ya llegamos");
  const { data: c } = await db
    .from("conversations")
    .select("id, guest_id")
    .eq("property_id", h.propertyId)
    .single();
  expect(c!.guest_id).toBe(s.guestId);
  conversationId = c!.id;
  for (const [key, hotel] of [
    ["owner", h],
    ["otherOwner", other],
  ] as const) {
    users[key] = await createTestUser(db, `satisfaccion-${key}`);
    await db
      .from("memberships")
      .insert({ user_id: users[key].id, org_id: hotel.orgId, role: "owner" })
      .throwOnError();
  }
}, 120_000);
afterAll(async () => {
  await deleteTestUsers(db, Object.values(users));
  await deleteWebHotel(db, h);
  await deleteWebHotel(db, other);
}, 60_000);

describe("pulso por WhatsApp", () => {
  it("sale en la charla, y un pedido con número no cuenta como respuesta", async () => {
    await db
      .from("contact_policies")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        accelerated_minutes_per_day: 1,
      })
      .throwOnError();
    await runJourneys(db, { propertyId: h.propertyId });
    await runJourneys(db, {
      propertyId: h.propertyId,
      now: new Date(Date.now() + 1.5 * MIN),
    });
    const steps = await log(s.reservationId);
    expect(steps.find((l) => l.step === "pulso")).toMatchObject({
      status: "sent",
      channel: "whatsapp_session",
    });
    const { data: asked } = await db
      .from("messages")
      .select("body")
      .eq("conversation_id", conversationId)
      .eq("meta->>survey", "pulse");
    expect(asked).toHaveLength(1);
    expect(asked![0]!.body).toContain("del 1 (muy mal) al 5 (muy bien)");

    const r = await say("2 toallas por favor");
    expect(r.toReply).toHaveLength(1);
    const { count } = await db
      .from("survey_responses")
      .select("id", { count: "exact", head: true })
      .eq("reservation_id", s.reservationId);
    expect(count).toBe(0);
  });

  it("un 2 avisa al encargado, crea la tarea urgente y pregunta qué pasó", async () => {
    const started = Date.now();
    const r = await say("2");
    expect(r.toReply).toEqual([]);
    expect(r.toRead).toEqual([property()]);
    const { data: t } = await db
      .from("tasks")
      .select("id, type, priority, title, unit_id")
      .eq("reservation_id", s.reservationId)
      .eq("type", "recovery")
      .single();
    expect(t).toMatchObject({
      priority: "urgent",
      title: "Huésped disconforme: puso 2 de 5",
      unit_id: s.unitId,
    });
    const { data: notice } = await db
      .from("events")
      .select("properties, occurred_at")
      .eq("property_id", h.propertyId)
      .eq("name", "manager_notified");
    expect(notice).toHaveLength(1);
    expect(JSON.stringify(notice![0]!.properties)).toContain("2 de 5");
    expect(Date.now() - started).toBeLessThan(60_000);
    expect((await lastOut()).body).toContain("¿Qué pasó?");

    // Lo que cuenta queda en la tarea y tampoco lo contesta el vendedor.
    expect((await say("No sale agua caliente")).toReply).toEqual([]);
    const { data: after } = await db
      .from("tasks")
      .select("details")
      .eq("id", t!.id)
      .single();
    expect(after!.details).toBe("El huésped contó: No sale agua caliente");
    // Y ahí se termina: lo siguiente es un mensaje común.
    expect((await say("1")).toReply).toHaveLength(1);
  });
});

describe("encuesta de salida y reseña", () => {
  const stay = async (firstName: string, from: number) => {
    const x = await seedInHouse(db, h, { firstName, from, nights: 1 });
    await db
      .from("reservations")
      .update({
        status: "checked_out",
        checked_out_at: new Date().toISOString(),
      })
      .eq("id", x.reservationId)
      .throwOnError();
    return x;
  };

  it("una sola respuesta por estadía, aunque la manden dos veces juntas", async () => {
    const x = await stay("Doble", -20);
    const r = await Promise.all(
      [1, 2].map(() =>
        saveSurvey(db, refOf(x), { nps: 3, best: "", improve: "el desayuno" }),
      ),
    );
    expect(r.filter((y) => !y.repeated)).toHaveLength(1);
    expect((await surveyAnswer(db, x.reservationId))!.nps).toBe(3);
    const { data: t } = await db
      .from("tasks")
      .select("title, details")
      .eq("reservation_id", x.reservationId);
    expect(t).toEqual([
      { title: "Se fue disconforme: puso 3 de 10", details: "el desayuno" },
    ]);
  });

  it("el pedido de reseña sale solo a quien puso 9 o 10", async () => {
    const start = new Date();
    const found: Record<string, StepLog | undefined> = {};
    const people = [
      ["Contenta", -40, 10],
      ["Neutra", -45, 8],
      ["Enojada", -50, 2],
      ["Callada", -55, null],
    ] as const;
    const stays = [];
    for (const [name, from, nps] of people) {
      const x = await stay(name, from);
      stays.push([name, x] as const);
      if (nps !== null)
        await saveSurvey(db, refOf(x), { nps, best: "", improve: "" });
      await db
        .from("guests")
        .update({ email: `${name.toLowerCase()}-${h.run}@example.com` })
        .eq("id", x.guestId)
        .throwOnError();
      await db
        .from("consents")
        .insert({
          org_id: h.orgId,
          guest_id: x.guestId,
          kind: "marketing_email",
          granted: true,
          source: "test",
          text_shown: "Quiero recibir novedades",
        })
        .throwOnError();
      const { data: j } = await db
        .from("journeys")
        .select("id")
        .eq("property_id", h.propertyId)
        .eq("key", "estadia")
        .single();
      await db
        .from("journey_runs")
        .insert({
          org_id: h.orgId,
          property_id: h.propertyId,
          journey_id: j!.id,
          guest_id: x.guestId,
          reservation_id: x.reservationId,
          run_key: x.reservationId,
          started_at: start.toISOString(),
          accelerated_minutes: 1,
          next_run_at: start.toISOString(),
          status: "scheduled",
        })
        .throwOnError();
    }
    for (const m of [0, 1, 2, 3, 4, 6])
      await runJourneys(db, {
        propertyId: h.propertyId,
        now: new Date(start.getTime() + m * MIN),
      });
    for (const [name, x] of stays)
      found[name] = (await log(x.reservationId)).find(
        (l) => l.step === "resena",
      );
    expect(found.Contenta).toMatchObject({ status: "sent" });
    expect(found.Neutra).toMatchObject({
      status: "skipped",
      reason: "not_promoter",
    });
    expect(found.Enojada).toMatchObject({
      status: "skipped",
      reason: "not_promoter",
    });
    expect(found.Callada).toMatchObject({
      status: "skipped",
      reason: "no_answer",
    });
    angryId = stays[2]![1].guestId;
    const { data: asked } = await db
      .from("events")
      .select("guest_id")
      .eq("property_id", h.propertyId)
      .eq("name", "review_requested");
    expect(asked).toEqual([{ guest_id: stays[0]![1].guestId }]);
  }, 60_000);

  it("quien se fue disconforme no recibe ventas", async () => {
    const c = await requestContact(db, {
      orgId: h.orgId,
      propertyId: h.propertyId,
      guestId: angryId,
      purpose: "marketing",
      allowedChannels: ["email"],
      source: "campaign",
      priority: 10,
      window: {
        notBefore: new Date(),
        notAfter: new Date(Date.now() + 86_400_000),
      },
      dedupKey: `sat:${h.run}`,
    });
    expect(c).toMatchObject({ decision: "rejected", reason: "recovery_only" });
  });
});

describe("lectura por tema", () => {
  it("lee encuestas y mensajes una sola vez y descarta las citas inventadas", async () => {
    const before = await pending();
    // La encuesta, "Hola, ya llegamos", el pedido y lo que contó de la queja.
    expect(before.map((x) => x.source)).toContain("survey");
    expect(before.map((x) => x.body)).toContain("No sale agua caliente");
    // Los números sueltos no son textos.
    expect(before.every((x) => x.body.length >= 8)).toBe(true);
    const { transport } = claude((prompt) => {
      const n = [...prompt.matchAll(/TEXTO (\d+) [^\n]*\n(.*)/g)].find((m) =>
        m[2]!.includes("el desayuno"),
      );
      return {
        items: n
          ? [
              item({ text: Number(n[1]), quote: "el desayuno" }),
              item({
                text: Number(n[1]),
                aspect: "wifi",
                quote: "el wifi malo",
              }),
              item({ text: 99 }),
            ]
          : [],
      };
    });
    const r = await readFeedback(db, property(), { transport });
    expect(r).toMatchObject({ read: before.length, items: 1, failed: 0 });
    expect(await pending()).toEqual([]);
    const { data } = await db
      .from("feedback_items")
      .select(
        "aspect, sentiment, quote, segment, unit_id, source, journey_stage",
      )
      .eq("property_id", h.propertyId);
    expect(data).toEqual([
      {
        aspect: "desayuno",
        sentiment: -1,
        quote: "el desayuno",
        segment: "parejas",
        unit_id: s.unitId,
        source: "survey",
        journey_stage: "estadia",
      },
    ]);
  });

  it("si la respuesta viene mal armada, se salva el resto y el malo se reintenta hasta 3 veces", async () => {
    const add = (body: string) =>
      db
        .from("feedback_notes")
        .insert({ org_id: h.orgId, property_id: h.propertyId, body })
        .throwOnError();
    await add("Nota rota");
    await add("Dicen que la pileta es un sueño");
    const { transport, calls } = claude((prompt) =>
      prompt.includes("Nota rota")
        ? "esto no es JSON"
        : {
            items: [
              item({
                aspect: "pileta_spa",
                sentiment: 2,
                severity: "high",
                quote: "la pileta es un sueño",
              }),
            ],
          },
    );
    expect(await readFeedback(db, property(), { transport })).toMatchObject({
      read: 1,
      items: 1,
      failed: 1,
    });
    expect(calls.length).toBeLessThanOrEqual(5);
    for (let i = 0; i < 2; i++)
      expect((await readFeedback(db, property(), { transport })).failed).toBe(
        1,
      );
    // A la tercera se deja de insistir.
    expect(await pending()).toEqual([]);
    const { data } = await db
      .from("feedback_items")
      .select("severity")
      .eq("property_id", h.propertyId)
      .eq("aspect", "pileta_spa");
    // Un elogio nunca es grave.
    expect(data).toEqual([{ severity: "low" }]);
  });

  it("una categoría que no existe también es una respuesta inválida", async () => {
    await db
      .from("feedback_notes")
      .insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        body: "La decoración es linda",
      })
      .throwOnError();
    const { transport } = claude(() => ({
      items: [item({ aspect: "decoracion", quote: "La decoración es linda" })],
    }));
    expect((await readFeedback(db, property(), { transport })).failed).toBe(1);
  });
});

describe("mapa y aislamiento", () => {
  it("el dueño ve su mapa; el de otro hotel, nada", async () => {
    const from = h.day(-90);
    const map = async (u: TestUser) =>
      SatisfactionData.parse(
        (
          await u.client
            .rpc("satisfaction_map", {
              p_property_id: h.propertyId,
              p_from: from,
            })
            .throwOnError()
        ).data,
      );
    const mine = await map(users.owner!);
    expect(mine.nps.reduce((a, r) => a + r.n, 0)).toBe(4);
    expect(mine.pulse).toMatchObject([{ n: 1, total: 2, low: 1 }]);
    expect(mine.months.map((m) => m.aspect).sort()).toEqual([
      "desayuno",
      "pileta_spa",
    ]);
    const theirs = await map(users.otherOwner!);
    expect(Object.values(theirs).flat()).toEqual([]);
  });

  it("notas y marcas de lectura: cada hotel las suyas, y las marcas no se escriben a mano", async () => {
    for (const table of ["feedback_notes", "feedback_reads"] as const) {
      const own = await users
        .owner!.client.from(table)
        .select("id")
        .eq("property_id", h.propertyId);
      expect(own.data!.length).toBeGreaterThan(0);
      const theirs = await users
        .otherOwner!.client.from(table)
        .select("id")
        .eq("property_id", h.propertyId);
      expect(theirs.data).toEqual([]);
    }
    const note = await users.otherOwner!.client.from("feedback_notes").insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      body: "Me metí",
    });
    expect(note.error?.code).toBe("42501");
    const mark = await users.owner!.client.from("feedback_reads").insert({
      org_id: h.orgId,
      property_id: h.propertyId,
      source: "staff",
      source_id: crypto.randomUUID(),
      status: "read",
    });
    expect(mark.error?.code).toBe("42501");
    const rpc = await users.owner!.client.rpc("pending_feedback", {
      p_property_id: h.propertyId,
    });
    expect(rpc.error?.code).toBe("42501");
  });
});
