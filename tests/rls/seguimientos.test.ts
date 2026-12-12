// Seguimientos de cotizaciones contra la base (WhatsApp simulado): se programan 3 al enviar la
// cotización, se cancelan al pagar, al contestar y con la baja, la tarea despacha solo los
// vencidos pasando por el motor de contacto, frena por baja y vence cotizaciones.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { requestContact } from "@/domain/contact";
import {
  cancelFollowupsForInbound,
  scheduleQuoteFollowups,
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

describe("programar", () => {
  it("al enviar una cotización sin pago quedan 3 pasos; repetir no duplica", async () => {
    const m = await makeQuote();
    expect(await scheduleQuoteFollowups(db, m.quoteId, T0)).toEqual({
      scheduled: 3,
      existing: 0,
    });
    expect(await scheduleQuoteFollowups(db, m.quoteId, T0)).toEqual({
      scheduled: 0,
      existing: 3,
    });
    const rows = await followups(m.quoteId);
    expect(rows.map((r) => r.step)).toEqual(["24h", "72h", "7d"]);
    expect(rows.every((r) => r.status === "scheduled")).toBe(true);
    // Ventana: último mensaje T0-2h, cierra a T0+22h: el de 24 h sale a T0+21,5h.
    expect(new Date(rows[0]!.due_at).toISOString()).toBe(at(21.5));
    expect(new Date(rows[1]!.due_at).toISOString()).toBe(at(-1.5 + 72));
  });
});

describe("cancelar", () => {
  it("al pagar la seña: cotización pagada, evento deposit_paid y pasos cancelados", async () => {
    const m = await makeQuote();
    await scheduleQuoteFollowups(db, m.quoteId, T0);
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
    ).toHaveLength(3);
    // Pagar dos veces no hace nada.
    expect(await markQuotePaid(db, m.quoteId, { simulated: true })).toEqual({
      ok: false,
      reason: "not_payable",
    });
  });

  it("cuando el huésped contesta", async () => {
    const m = await makeQuote();
    await scheduleQuoteFollowups(db, m.quoteId, T0);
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
    await scheduleQuoteFollowups(db, m.quoteId, T0);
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
    const blocked = await makeQuote({ lastInboundHours: -30 });
    const expiring = await makeQuote({ validHours: 1 });
    for (const m of [ok, blocked, expiring])
      await scheduleQuoteFollowups(db, m.quoteId, T0);
    await db
      .from("suppressions")
      .insert({
        org_id: org,
        guest_id: blocked.guestId,
        channel: "whatsapp",
        reason: "unsubscribe",
      });

    // Día siguiente 12:36: venció el de 24 h de "ok" (T0+21,5h) y el de "blocked"; nada más.
    const later = new Date(T0.getTime() + 21.6 * H);
    const r = await runQuoteFollowups(db, later, { propertyId: prop });
    expect(r.expired).toBe(1);

    const okRows = await followups(ok.quoteId);
    expect(okRows[0]).toMatchObject({
      step: "24h",
      status: "sent",
      channel: "whatsapp_session",
    });
    expect(okRows[0]!.message_id).not.toBeNull();
    expect(okRows.slice(1).map((x) => x.status)).toEqual([
      "scheduled",
      "scheduled",
    ]);
    const { data: msg } = await db
      .from("messages")
      .select("body, sender_type")
      .eq("id", okRows[0]!.message_id!)
      .single();
    expect(msg!.sender_type).toBe("ai");
    expect(msg!.body).toContain("Hola Lucía");
    expect(msg!.body).toContain("/r/pago/");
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

    const blockedRows = await followups(blocked.quoteId);
    expect(blockedRows[0]).toMatchObject({
      step: "24h",
      status: "skipped",
      skip_reason: "suppressed",
    });

    const expiredRows = await followups(expiring.quoteId);
    expect(
      expiredRows.every(
        (x) => x.status === "cancelled" && x.cancel_reason === "quote_expired",
      ),
    ).toBe(true);
    const { data: q } = await db
      .from("quotes")
      .select("status, expired_at")
      .eq("id", expiring.quoteId)
      .single();
    expect(q!.status).toBe("expired");
    expect(q!.expired_at).not.toBeNull();

    // Una segunda pasada no vuelve a mandar.
    const again = await runQuoteFollowups(db, later, { propertyId: prop });
    expect(again.processed.sent).toBe(0);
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
