// Seguimientos de cotizaciones contra la base (WhatsApp simulado): hasta 2 por
// conversación, se cancelan al pagar, al contestar y con la baja, la tarea despacha solo los
// vencidos pasando por el motor de contacto, frena por baja y vence cotizaciones. El texto lo
// escribe una IA de mentira: no gasta crédito.
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transport } from "@/ai/client";
import { requestContact } from "@/domain/contact";
import {
  cancelFollowupsForInbound,
  scheduleFollowups,
} from "@/domain/sales/followups";
import { markQuotePaid } from "@/domain/sales/quotes";
import { runQuoteFollowups } from "@/trigger/quote-followups";
import { localToUtc, toLocalDateString } from "@/lib/dates";
import { adminClient, runId } from "../helpers/supabase";

const db = adminClient();
const id = runId();
const TZ = "America/Argentina/Buenos_Aires";
const H = 3_600_000;
// Todo se arma alrededor de hoy a las 15 h en Argentina, para que los horarios sean previsibles.
const T0 = localToUtc(toLocalDateString(new Date(), TZ), "15:00", TZ);
const at = (hours: number) => new Date(T0.getTime() + hours * H).toISOString();
let org: string;
let prop: string;
let n = 0;

beforeAll(async () => {
  process.env.WHATSAPP_MODE = "mock";
  const { data: o, error } = await db
    .from("organizations")
    .insert({
      kind: "client",
      name: `Seguimientos ${id}`,
      slug: `seguimientos-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  if (error) throw error;
  org = o.id;
  const { data: p } = await db
    .from("properties")
    .insert({
      org_id: org,
      name: "Cabañas del Test",
      slug: `seguimientos-hotel-${id}`,
      is_demo: true,
      settings: { bot: { mode: "autopilot" } },
    })
    .select("id")
    .single();
  prop = p!.id;
  await db.from("integrations").insert({
    org_id: org,
    property_id: prop,
    provider: "whatsapp",
    status: "active",
    external_ids: { mode: "mock", phone_number_id: `seg-${id}` },
  });
});

afterAll(async () => {
  if (org) await db.from("organizations").delete().eq("id", org);
});

type Made = { quoteId: string; conversationId: string; guestId: string };

/** Huésped con conversación de WhatsApp, oportunidad cotizada y cotización ya enviada. */
async function makeQuote(
  opts: { lastInboundHours?: number; validHours?: number } = {},
): Promise<Made> {
  n++;
  const phone = `+54935160${String(parseInt(id, 16) % 1000).padStart(3, "0")}${String(n).padStart(2, "0")}`;
  const { data: g } = await db
    .from("guests")
    .insert({
      org_id: org,
      first_name: "Lucía",
      display_name: `Lucía ${n}`,
      phone_e164: phone,
      is_demo: true,
    })
    .select("id")
    .single();
  const { data: c } = await db
    .from("conversations")
    .insert({
      org_id: org,
      property_id: prop,
      guest_id: g!.id,
      channel: "whatsapp",
      external_thread_id: phone.slice(1),
      last_inbound_at: at(opts.lastInboundHours ?? -2),
      is_demo: true,
    })
    .select("id")
    .single();
  const { data: opp } = await db
    .from("opportunities")
    .insert({
      org_id: org,
      property_id: prop,
      guest_id: g!.id,
      conversation_id: c!.id,
      stage: "quoted",
      is_demo: true,
    })
    .select("id")
    .single();
  const { data: q, error } = await db
    .from("quotes")
    .insert({
      org_id: org,
      property_id: prop,
      guest_id: g!.id,
      opportunity_id: opp!.id,
      status: "sent",
      currency: "ARS",
      total_cents: 30_000_000,
      subtotal_cents: 30_000_000,
      deposit_cents: 9_000_000,
      availability_verified: true,
      items: {
        unit_type: "Cabaña 4",
        check_in: "2027-01-08",
        check_out: "2027-01-11",
      },
      valid_until: at(opts.validHours ?? 48),
      created_at: at(-1.5),
    })
    .select("id")
    .single();
  if (error) throw error;
  await db.from("messages").insert({
    org_id: org,
    conversation_id: c!.id,
    direction: "in",
    sender_type: "guest",
    body: "Hola, ¿tienen lugar del 8 al 11 de enero?",
    sent_at: at(opts.lastInboundHours ?? -2),
  });
  await db.from("messages").insert({
    org_id: org,
    conversation_id: c!.id,
    direction: "out",
    sender_type: "ai",
    body: "Te paso la cotización",
    status: "sent",
    sent_at: at(-1.4),
  });
  return { quoteId: q!.id, conversationId: c!.id, guestId: g!.id };
}

async function followups(quoteId: string) {
  const { data } = await db
    .from("quote_followups")
    .select(
      "id, step, status, cancel_reason, skip_reason, due_at, channel, message_id, contact_log_id",
    )
    .eq("quote_id", quoteId)
    .order("due_at");
  return data ?? [];
}

/** IA de mentira: contesta siempre lo mismo y guarda lo que se le pidió. */
function fakeAi(text: string) {
  const asked: string[] = [];
  const transport: Transport = async (req) => {
    asked.push(JSON.stringify(req.messages.at(-1)));
    return {
      id: "msg",
      type: "message",
      role: "assistant",
      model: "prueba",
      content: [{ type: "text", text }],
      stop_reason: "end_turn",
      usage: { input_tokens: 10, output_tokens: 10 },
    } as unknown as Anthropic.Beta.BetaMessage;
  };
  return { transport, asked };
}

describe("programar", () => {
  it("quedan 2 por conversación; volver a programar reemplaza los pendientes", async () => {
    const m = await makeQuote();
    expect(await scheduleFollowups(db, m.conversationId, T0)).toEqual({
      scheduled: 2,
    });
    expect(await scheduleFollowups(db, m.conversationId, T0)).toEqual({
      scheduled: 2,
    });
    const rows = (await followups(m.quoteId)).filter(
      (r) => r.status === "scheduled",
    );
    expect(rows.map((r) => r.step)).toEqual(["first", "second"]);
    // Fecha lejana: 20 horas y 3 días después de las 15.
    expect(new Date(rows[0]!.due_at).toISOString()).toBe(at(20));
    expect(new Date(rows[1]!.due_at).toISOString()).toBe(at(72));
  });

  it("no programa si atiende una persona, si se perdió o si ya salieron dos", async () => {
    const paused = await makeQuote();
    await db
      .from("conversations")
      .update({ bot_state: "paused_by_human" })
      .eq("id", paused.conversationId);
    expect(await scheduleFollowups(db, paused.conversationId, T0)).toEqual({
      scheduled: 0,
      skipped: "paused",
    });
    const lost = await makeQuote();
    await db
      .from("opportunities")
      .update({ stage: "lost", lost_reason: "price" })
      .eq("conversation_id", lost.conversationId);
    expect(await scheduleFollowups(db, lost.conversationId, T0)).toEqual({
      scheduled: 0,
      skipped: "not_open",
    });
    const done = await makeQuote();
    await scheduleFollowups(db, done.conversationId, T0);
    await db
      .from("quote_followups")
      .update({ status: "sent", sent_at: T0.toISOString() })
      .eq("conversation_id", done.conversationId);
    expect(await scheduleFollowups(db, done.conversationId, T0)).toEqual({
      scheduled: 0,
      skipped: "max",
    });
  });
});

describe("cancelar", () => {
  it("al pagar la seña: cotización pagada, evento deposit_paid y pasos cancelados", async () => {
    const m = await makeQuote();
    await scheduleFollowups(db, m.conversationId, T0);
    const r = await markQuotePaid(db, m.quoteId, { simulated: true });
    expect(r).toMatchObject({ ok: true, afterFollowup: false });
    const rows = await followups(m.quoteId);
    expect(
      rows.every((x) => x.status === "cancelled" && x.cancel_reason === "paid"),
    ).toBe(true);
    const { data: q } = await db
      .from("quotes")
      .select("status, paid_at")
      .eq("id", m.quoteId)
      .single();
    expect(q!.status).toBe("paid");
    expect(q!.paid_at).not.toBeNull();
    const { data: ev } = await db
      .from("events")
      .select("name, confidence")
      .eq("org_id", org)
      .in("name", ["deposit_paid", "quote_followup_cancelled"])
      .contains("properties", { quote_id: m.quoteId });
    expect(ev!.filter((e) => e.name === "deposit_paid")).toEqual([
      { name: "deposit_paid", confidence: "hypothesis" },
    ]);
    expect(
      ev!.filter((e) => e.name === "quote_followup_cancelled"),
    ).toHaveLength(2);
    // Pagar dos veces no hace nada.
    expect(await markQuotePaid(db, m.quoteId, { simulated: true })).toEqual({
      ok: false,
      reason: "not_payable",
    });
  });

  it("cuando el huésped contesta", async () => {
    const m = await makeQuote();
    await scheduleFollowups(db, m.conversationId, T0);
    const { data: msg } = await db
      .from("messages")
      .insert({
        org_id: org,
        conversation_id: m.conversationId,
        direction: "in",
        sender_type: "guest",
        body: "Lo hablo con mi pareja y te digo",
      })
      .select("id")
      .single();
    await cancelFollowupsForInbound(db, [
      { conversationId: m.conversationId, messageId: msg!.id },
    ]);
    const rows = await followups(m.quoteId);
    expect(
      rows.every(
        (x) => x.status === "cancelled" && x.cancel_reason === "guest_replied",
      ),
    ).toBe(true);
  });

  it("cuando pide que no le escriban más: baja de WhatsApp registrada", async () => {
    const m = await makeQuote();
    await scheduleFollowups(db, m.conversationId, T0);
    const { data: msg } = await db
      .from("messages")
      .insert({
        org_id: org,
        conversation_id: m.conversationId,
        direction: "in",
        sender_type: "guest",
        body: "No me escriban más, gracias",
      })
      .select("id")
      .single();
    await cancelFollowupsForInbound(db, [
      { conversationId: m.conversationId, messageId: msg!.id },
    ]);
    const rows = await followups(m.quoteId);
    expect(
      rows.every(
        (x) => x.status === "cancelled" && x.cancel_reason === "opted_out",
      ),
    ).toBe(true);
    const { data: s } = await db
      .from("suppressions")
      .select("channel, reason")
      .eq("guest_id", m.guestId);
    expect(s).toEqual([{ channel: "whatsapp", reason: "unsubscribe" }]);
  });
});

describe("despachar", () => {
  it("manda solo lo vencido, frena por baja y vence cotizaciones", async () => {
    const ok = await makeQuote();
    const blocked = await makeQuote({ lastInboundHours: -3 });
    const expiring = await makeQuote({ validHours: 1 });
    for (const m of [ok, blocked, expiring])
      await scheduleFollowups(db, m.conversationId, T0);
    await db.from("suppressions").insert({
      org_id: org,
      guest_id: blocked.guestId,
      channel: "whatsapp",
      reason: "unsubscribe",
    });

    const ai = fakeAi("¿Te quedó alguna duda con la propuesta?");
    const later = new Date(T0.getTime() + 20.1 * H);
    const r = await runQuoteFollowups(db, later, {
      propertyId: prop,
      transport: ai.transport,
    });
    expect(r.expired).toBe(1);

    const okRows = await followups(ok.quoteId);
    expect(okRows[0]).toMatchObject({
      step: "first",
      status: "sent",
      channel: "whatsapp_session",
    });
    expect(okRows[1]!.status).toBe("scheduled");
    const { data: msg } = await db
      .from("messages")
      .select("body, sender_type")
      .eq("id", okRows[0]!.message_id!)
      .single();
    expect(msg).toEqual({
      sender_type: "ai",
      body: "¿Te quedó alguna duda con la propuesta?",
    });
    expect(ai.asked[0]).toContain("primer seguimiento");
    const { data: log } = await db
      .from("contact_log")
      .select("decision, channel, source, purpose")
      .eq("id", okRows[0]!.contact_log_id!)
      .single();
    expect(log).toEqual({
      decision: "sent",
      channel: "whatsapp_session",
      source: "quote_followup",
      purpose: "marketing",
    });

    expect((await followups(blocked.quoteId))[0]).toMatchObject({
      status: "skipped",
      skip_reason: "suppressed",
    });
    // La cotización venció, pero la charla se retoma igual con el precio de hoy.
    expect((await followups(expiring.quoteId))[0]!.status).toBe("sent");
    const { data: q } = await db
      .from("quotes")
      .select("status, expired_at")
      .eq("id", expiring.quoteId)
      .single();
    expect(q!.status).toBe("expired");
    expect(q!.expired_at).not.toBeNull();

    // Una segunda pasada no vuelve a mandar.
    const again = await runQuoteFollowups(db, later, {
      propertyId: prop,
      transport: ai.transport,
    });
    expect(again.processed.sent).toBe(0);
  });

  it("no sale con un link ni si la persona contestó después", async () => {
    const link = await makeQuote();
    const replied = await makeQuote();
    for (const m of [link, replied])
      await scheduleFollowups(db, m.conversationId, T0);
    await db
      .from("conversations")
      .update({ last_inbound_at: new Date(Date.now() + 60_000).toISOString() })
      .eq("id", replied.conversationId);
    await runQuoteFollowups(db, new Date(T0.getTime() + 20.1 * H), {
      propertyId: prop,
      transport: fakeAi("Pagá acá: https://x.test/r/pago/1").transport,
    });
    expect((await followups(link.quoteId))[0]).toMatchObject({
      status: "skipped",
      skip_reason: "text_not_ok",
    });
    expect((await followups(replied.quoteId))[0]).toMatchObject({
      status: "cancelled",
      cancel_reason: "guest_replied",
    });
  });

  it("el motor deja una sola decisión por clave", async () => {
    const m = await makeQuote();
    const req = {
      orgId: org,
      propertyId: prop,
      guestId: m.guestId,
      conversationId: m.conversationId,
      purpose: "marketing" as const,
      source: "quote_followup" as const,
      priority: 50,
      allowedChannels: ["whatsapp_session" as const, "email" as const],
      window: { notBefore: T0, notAfter: new Date(T0.getTime() + 24 * H) },
      dedupKey: `test:${id}:${m.quoteId}`,
      now: T0,
    };
    const first = await requestContact(db, req);
    const second = await requestContact(db, req);
    expect(first).toMatchObject({
      decision: "scheduled",
      channel: "whatsapp_session",
    });
    expect(second).toEqual(first);
    const { count } = await db
      .from("contact_log")
      .select("id", { count: "exact", head: true })
      .eq("dedup_key", req.dedupKey);
    expect(count).toBe(1);
  });
});
