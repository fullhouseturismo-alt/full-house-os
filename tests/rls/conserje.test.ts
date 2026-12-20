// Conserje contra la base: pedidos sin duplicar, quién ve cada tarea, chat sin venta, pedidos leídos de
// la charla (con Claude simulado), pulso, avisos de vencidas y los intentos del QR cerrados a todos.
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Transport } from "@/ai/client";
import { detectGuestRequests } from "@/ai/concierge/detect";
import { loadGuestChat, sendGuestChat } from "@/domain/concierge/chat";
import { savePulse } from "@/domain/concierge/pulse";
import {
  completeTask,
  createGuestRequest,
  type StayRef,
} from "@/domain/concierge/tasks";
import { runTaskAlerts } from "@/integrations/task-alerts";
import { openStay, unitByCode } from "@/lib/unit-link";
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

vi.mock("server-only", () => ({}));

const db = adminClient();
let h: WebHotel;
let other: WebHotel;
let s: TestStay;
let ref: StayRef & { guestId: string };
const users: Record<string, TestUser> = {};

const MIN = 60_000;
const ids = async (u: TestUser) =>
  (
    (
      await u.client
        .from("tasks")
        .select("id")
        .eq("property_id", h.propertyId)
        .throwOnError()
    ).data ?? []
  ).map((t) => t.id);

beforeAll(async () => {
  h = await createWebHotel(db);
  other = await createWebHotel(db);
  s = await seedInHouse(db, h);
  ref = {
    orgId: h.orgId,
    propertyId: h.propertyId,
    reservationId: s.reservationId,
    guestId: s.guestId,
    unitId: s.unitId,
  };
  for (const [key, hotel, role] of [
    ["clean", h, "housekeeping"],
    ["owner", h, "owner"],
    ["otherOwner", other, "owner"],
  ] as const) {
    users[key] = await createTestUser(db, `conserje-${key}`);
    await db
      .from("memberships")
      .insert({
        user_id: users[key].id,
        org_id: hotel.orgId,
        role,
        ...(role === "housekeeping" ? { property_id: hotel.propertyId } : {}),
      })
      .throwOnError();
  }
}, 120_000);
afterAll(async () => {
  await deleteTestUsers(db, Object.values(users));
  await deleteWebHotel(db, h);
  await deleteWebHotel(db, other);
}, 60_000);

const ask = (key: "toallas" | "otro", r: string, details = "") =>
  createGuestRequest(db, {
    stay: ref,
    settings: {},
    key,
    details,
    origin: "guest_app",
    ref: r,
  });

describe("pedidos", () => {
  it("el mismo pedido dos veces es una sola tarea, aunque llegue junto", async () => {
    const key = `guest:${crypto.randomUUID()}`;
    const r = await Promise.all([ask("toallas", key), ask("toallas", key)]);
    expect(r.filter((x) => x?.created)).toHaveLength(1);
    expect(r[0]!.id).toBe(r[1]!.id);
    const { data: t } = await db
      .from("tasks")
      .select("type, unit_id, due_at, created_at, origin")
      .eq("id", r[0]!.id)
      .single();
    expect(t).toMatchObject({
      type: "housekeeping",
      unit_id: s.unitId,
      origin: "guest_app",
    });
    const { count } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("dedup_key", `request:${r[0]!.id}`);
    expect(count).toBe(1);
  });
  it("limpieza ve las toallas y no lo de recepción; otro hotel no ve nada", async () => {
    const towels = (await ask("toallas", `guest:${crypto.randomUUID()}`))!.id;
    const desk = (await ask(
      "otro",
      `guest:${crypto.randomUUID()}`,
      "Una cuna",
    ))!.id;
    const clean = await ids(users.clean);
    expect(clean).toContain(towels);
    expect(clean).not.toContain(desk);
    expect(await ids(users.owner)).toEqual(
      expect.arrayContaining([towels, desk]),
    );
    expect(await ids(users.otherOwner)).toEqual([]);
  });
  it("un pedido apagado no se crea", async () => {
    const r = await createGuestRequest(db, {
      stay: ref,
      settings: { concierge: { requests: { toallas: { on: false } } } },
      key: "toallas",
      details: "",
      origin: "guest_app",
      ref: `guest:${crypto.randomUUID()}`,
    });
    expect(r).toBeNull();
  });
  it("se cierra una sola vez y solo desde su hotel", async () => {
    const id = (await ask("toallas", `guest:${crypto.randomUUID()}`))!.id;
    const by = { id, userId: users.owner.id };
    expect(
      await completeTask(db, { ...by, propertyId: other.propertyId }),
    ).toBe(false);
    expect(await completeTask(db, { ...by, propertyId: h.propertyId })).toBe(
      true,
    );
    expect(await completeTask(db, { ...by, propertyId: h.propertyId })).toBe(
      false,
    );
  });
  it("una tarea vencida avisa una sola vez, aunque corran dos a la vez", async () => {
    const t = (await ask("toallas", `guest:${crypto.randomUUID()}`))!;
    const opts = {
      propertyId: h.propertyId,
      now: new Date(Date.now() + 46 * MIN),
    };
    const before = await runTaskAlerts(db, { ...opts, now: new Date() });
    expect(before.notified).toBe(0);
    await Promise.all([runTaskAlerts(db, opts), runTaskAlerts(db, opts)]);
    expect((await runTaskAlerts(db, opts)).notified).toBe(0);
    const { data } = await db
      .from("tasks")
      .select("overdue_notified_at")
      .eq("id", t.id)
      .single();
    expect(data!.overdue_notified_at).not.toBeNull();
  });
});

const send = async (...a: Parameters<typeof sendGuestChat>) => {
  const r = await sendGuestChat(...a);
  if (r.duplicate) throw new Error("mensaje repetido");
  return r;
};

describe("chat con recepción", () => {
  it("entra a la bandeja sin abrir una venta y lo atiende una persona", async () => {
    const id = crypto.randomUUID();
    const m = {
      id,
      text: "Hola, ¿a qué hora cierra la pileta?",
      isDemo: true,
      name: "Paula Giménez",
    };
    const r = await send(db, ref, m);
    expect((await sendGuestChat(db, ref, m)).duplicate).toBe(true);
    const { data: c } = await db
      .from("conversations")
      .select("guest_id, bot_state, channel")
      .eq("id", r.conversationId)
      .single();
    expect(c).toEqual({
      guest_id: s.guestId,
      bot_state: "paused_by_human",
      channel: "webchat",
    });
    const { count } = await db
      .from("opportunities")
      .select("id", { count: "exact", head: true })
      .eq("property_id", h.propertyId);
    expect(count).toBe(0);
    await db
      .from("messages")
      .insert([
        {
          org_id: h.orgId,
          conversation_id: r.conversationId,
          direction: "out",
          sender_type: "human",
          body: "A las 20.",
          status: "sent",
        },
        {
          org_id: h.orgId,
          conversation_id: r.conversationId,
          direction: "out",
          sender_type: "ai",
          body: "BORRADOR",
          status: "queued",
          draft_status: "proposed",
        },
      ])
      .throwOnError();
    const chat = await loadGuestChat(db, ref);
    expect(chat.map((x) => x.text)).toEqual([m.text, "A las 20."]);
    expect(
      await loadGuestChat(db, {
        ...ref,
        propertyId: other.propertyId,
        orgId: other.orgId,
      }),
    ).toEqual([]);
  });

  const claude = (out: unknown) => {
    let calls = 0;
    const transport: Transport = async () => {
      calls++;
      return {
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [{ type: "text", text: JSON.stringify(out), citations: null }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: {
          input_tokens: 300,
          output_tokens: 40,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      } as unknown as Anthropic.Beta.BetaMessage;
    };
    return { transport, calls: () => calls };
  };

  it("si pide algo en la charla se crea la tarea, y leerla de nuevo no la repite", async () => {
    const r = await send(db, ref, {
      id: crypto.randomUUID(),
      text: "¿Me traen dos toallas más?",
      isDemo: true,
      name: null,
    });
    const c = claude({
      requests: [
        { message: 2, category: "toallas", detail: "Dos toallas más" },
        { message: 9, category: "lena", detail: "x" },
      ],
    });
    expect(await detectGuestRequests(db, r.conversationId, c)).toEqual({
      status: "done",
      created: 1,
    });
    expect(await detectGuestRequests(db, r.conversationId, c)).toEqual({
      status: "skipped",
      reason: "no_messages",
    });
    expect(c.calls()).toBe(1);
    const { data: t } = await db
      .from("tasks")
      .select("title, details, origin")
      .eq("source_ref", `msg:${r.messageId}:toallas`)
      .single();
    expect(t).toEqual({
      title: "Toallas limpias",
      details: "Dos toallas más",
      origin: "message",
    });
  });

  it("si no está alojado no se llama al modelo", async () => {
    const free = await seedInHouse(db, other, {
      from: 10,
      status: "confirmed",
    });
    const r = await send(
      db,
      {
        orgId: other.orgId,
        propertyId: other.propertyId,
        reservationId: free.reservationId,
        guestId: free.guestId,
        unitId: null,
      },
      {
        id: crypto.randomUUID(),
        text: "¿Me traen toallas?",
        isDemo: true,
        name: null,
      },
    );
    const c = claude({ requests: [] });
    expect(await detectGuestRequests(db, r.conversationId, c)).toEqual({
      status: "skipped",
      reason: "not_staying",
    });
    expect(c.calls()).toBe(0);
  });
});

describe("¿cómo va todo?", () => {
  it("un puntaje bajo crea una tarea urgente y vale una vez por día", async () => {
    const p = { score: 2, comment: "No hay agua caliente", today: h.today };
    expect(await savePulse(db, ref, p)).toEqual({ low: true, repeated: false });
    expect(await savePulse(db, ref, p)).toEqual({ low: true, repeated: true });
    const { data } = await db
      .from("tasks")
      .select("type, priority, details")
      .eq("source_ref", `pulse:${s.reservationId}:${h.today}`);
    expect(data).toEqual([
      { type: "recovery", priority: "urgent", details: "No hay agua caliente" },
    ]);
    const { count } = await db
      .from("survey_responses")
      .select("id", { count: "exact", head: true })
      .eq("reservation_id", s.reservationId);
    expect(count).toBe(1);
  });
});

describe("QR de la unidad", () => {
  it("abre la estadía en curso con el apellido y corta después de 5 errores", async () => {
    const v = (await unitByCode(s.code))!;
    expect(v.stay?.id).toBe(s.reservationId);
    const ok = await openStay(v, "gimenez", "10.0.0.1");
    expect(ok).toMatchObject({ ok: true, token: s.token });
    for (let i = 0; i < 5; i++)
      expect(await openStay(v, "otro", "10.0.0.2")).toEqual({
        ok: false,
        reason: "wrong",
      });
    expect(await openStay(v, "gimenez", "10.0.0.2")).toEqual({
      ok: false,
      reason: "blocked",
    });
    // Otro celular de la misma familia sigue pudiendo entrar.
    expect((await openStay(v, "Giménez", "10.0.0.3")).ok).toBe(true);
  });
  it("sin nadie alojado no hay nada que abrir; un código inventado no existe", async () => {
    const { data: u } = await db
      .from("units")
      .select("code")
      .eq("property_id", other.propertyId)
      .limit(1)
      .single();
    const v = (await unitByCode(u!.code!))!;
    expect(v.stay).toBeNull();
    expect(await openStay(v, "gimenez", "10.0.0.1")).toEqual({
      ok: false,
      reason: "no_stay",
    });
    expect(await unitByCode("no-existe-nada")).toBeNull();
    expect(await unitByCode("%")).toBeNull();
  });
  it("los intentos no los lee ni los escribe nadie desde la app", async () => {
    for (const u of [users.owner, users.otherOwner, users.clean]) {
      const { data, error } = await u.client
        .from("qr_access_attempts")
        .select("id");
      expect(error ?? data).not.toEqual(
        expect.arrayContaining([expect.anything()]),
      );
      const { error: w } = await u.client.from("qr_access_attempts").insert({
        org_id: h.orgId,
        property_id: h.propertyId,
        unit_id: s.unitId,
        ip_hash: "x",
      });
      expect(w).not.toBeNull();
    }
  });
});
