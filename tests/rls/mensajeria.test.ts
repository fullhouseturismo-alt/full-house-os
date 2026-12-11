// Circuito de WhatsApp contra la base (número simulado): mensaje con anuncio, webhook repetido,
// respuesta y estados, código ref, ventana cerrada, audio transcripto, webhook con firma y
// audios privados por cliente.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sendToConversation } from "@/integrations/channels";
import { processWhatsAppPayload } from "@/integrations/whatsapp/process";
import { signBody } from "@/integrations/whatsapp/webhook";
import { transcribeMessage } from "@/trigger/transcribe-audio";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";
import {
  audioPayload,
  statusPayload,
  textPayload,
} from "../helpers/whatsapp-payloads";

const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({
  ...(await orig<typeof import("next/server")>()),
  after: (fn: () => Promise<unknown>) => pending.push(fn()),
}));

const db = adminClient();
const id = runId();
const pid = `qa-${id}`;
const waId = `54935155${String(parseInt(id, 16) % 100000).padStart(5, "0")}`;
let orgA: string;
let orgB: string;
let propA: string;
let owner: TestUser;
let ownerB: TestUser;
const files: string[] = [];

beforeAll(async () => {
  process.env.ELEVENLABS_MODE = "mock";
  const { data: orgs, error } = await db
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Mensajes A ${id}`,
        slug: `mensajes-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Mensajes B ${id}`,
        slug: `mensajes-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug.startsWith("mensajes-a"))!.id;
  orgB = orgs.find((o) => o.slug.startsWith("mensajes-b"))!.id;
  const { data: prop } = await db
    .from("properties")
    .insert({
      org_id: orgA,
      name: "Hotel",
      slug: `mensajes-hotel-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  propA = prop!.id;
  await db.from("integrations").insert({
    org_id: orgA,
    property_id: propA,
    provider: "whatsapp",
    status: "active",
    external_ids: { mode: "mock", phone_number_id: pid },
  });
  owner = await createTestUser(db, "mensajes-a");
  ownerB = await createTestUser(db, "mensajes-b");
  await db.from("memberships").insert([
    { user_id: owner.id, org_id: orgA, role: "owner" },
    { user_id: ownerB.id, org_id: orgB, role: "owner" },
  ]);
});

afterAll(async () => {
  if (files.length) await db.storage.from("media").remove(files);
  await deleteTestUsers(db, [owner, ownerB]);
  await db.from("webhook_events").delete().like("external_id", `%${id}%`);
  await db.from("organizations").delete().in("id", [orgA, orgB]);
});

describe("mensaje entrante", () => {
  it("crea huésped, conversación con anuncio, oportunidad y eventos verificados", async () => {
    const body = textPayload({
      pid,
      wamid: `wamid.${id}.1`,
      from: waId,
      text: "Hola! Quiero info para el finde",
      name: "Lucía Gómez",
      referral: {
        source_id: "AD-123",
        headline: "Escapada a las sierras",
        ctwa_clid: `CTWA${id}`,
      },
    });
    const r = await processWhatsAppPayload(db, body);
    expect(r).toMatchObject({ messages: 1, duplicates: 0 });

    const { data: conv } = await db
      .from("conversations")
      .select(
        "id, guest_id, referral, free_entry_window_expires_at, awaiting_reply, service_window_expires_at, guests(display_name, phone_e164)",
      )
      .eq("property_id", propA)
      .eq("external_thread_id", waId)
      .single();
    expect(conv!.guests).toMatchObject({
      display_name: "Lucía Gómez",
      phone_e164: `+${waId}`,
    });
    expect(conv!.referral).toMatchObject({
      source_id: "AD-123",
      ctwa_clid: `CTWA${id}`,
    });
    expect(conv!.free_entry_window_expires_at).not.toBeNull();
    expect(conv!.awaiting_reply).toBe(true);
    expect(conv!.service_window_expires_at).not.toBeNull();

    const { data: opp } = await db
      .from("opportunities")
      .select("stage")
      .eq("conversation_id", conv!.id);
    expect(opp).toEqual([{ stage: "new" }]);
    const { data: ids } = await db
      .from("guest_identities")
      .select("kind")
      .eq("guest_id", conv!.guest_id!);
    expect(ids!.map((i) => i.kind).sort()).toEqual([
      "ctwa_clid",
      "phone",
      "wa_id",
    ]);
    const { data: evs } = await db
      .from("events")
      .select("name, confidence, ad_platform, ad_id")
      .eq("guest_id", conv!.guest_id!);
    expect(evs).toEqual(
      expect.arrayContaining([
        {
          name: "conversation_started",
          confidence: "verified",
          ad_platform: "meta",
          ad_id: "AD-123",
        },
        {
          name: "message_received",
          confidence: "verified",
          ad_platform: "meta",
          ad_id: "AD-123",
        },
      ]),
    );
  });

  it("un webhook repetido no duplica el mensaje", async () => {
    const body = textPayload({
      pid,
      wamid: `wamid.${id}.1`,
      from: waId,
      text: "Hola! Quiero info para el finde",
    });
    const r = await processWhatsAppPayload(db, body);
    expect(r).toMatchObject({ messages: 0, duplicates: 1 });
    const { count } = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("external_id", `wamid.${id}.1`);
    expect(count).toBe(1);
  });

  it("un número que no es de ningún alojamiento no se guarda", async () => {
    const r = await processWhatsAppPayload(
      db,
      textPayload({
        pid: `otro-${id}`,
        wamid: `wamid.${id}.x`,
        from: waId,
        text: "hola",
      }),
    );
    expect(r.unknownNumbers).toEqual([`otro-${id}`]);
  });
});

describe("respuesta y estados", () => {
  it("responde dentro de la entrada gratuita del anuncio, sin costo, y los estados avanzan", async () => {
    const { data: conv } = await db
      .from("conversations")
      .select("id")
      .eq("external_thread_id", waId)
      .eq("property_id", propA)
      .single();
    const sent = await sendToConversation(db, {
      orgId: orgA,
      conversationId: conv!.id,
      senderType: "human",
      senderUserId: owner.id,
      content: { type: "text", body: "Hola Lucía! Para qué fechas?" },
    });
    expect(sent.ok).toBe(true);
    const { data: msg } = await db
      .from("messages")
      .select("external_id, status, pricing_category, cost_micros")
      .eq("id", sent.ok ? sent.messageId : "")
      .single();
    expect(msg).toMatchObject({
      status: "sent",
      pricing_category: "free_entry",
      cost_micros: 0,
    });
    const { data: after } = await db
      .from("conversations")
      .select("awaiting_reply")
      .eq("id", conv!.id)
      .single();
    expect(after!.awaiting_reply).toBe(false);

    for (const status of ["delivered", "read", "delivered"]) {
      await processWhatsAppPayload(
        db,
        statusPayload({ pid, wamid: msg!.external_id!, status }),
      );
    }
    const { data: final } = await db
      .from("messages")
      .select("status")
      .eq("external_id", msg!.external_id!)
      .single();
    expect(final!.status).toBe("read");
  });

  it("con la ventana cerrada obliga a plantilla y cobra utility", async () => {
    const other = `54935166${String(parseInt(id, 16) % 100000).padStart(5, "0")}`;
    const twoDaysAgo = new Date(Date.now() - 48 * 3_600_000);
    await processWhatsAppPayload(
      db,
      textPayload({
        pid,
        wamid: `wamid.${id}.old`,
        from: other,
        text: "Consulta vieja",
        at: twoDaysAgo,
      }),
    );
    const { data: conv } = await db
      .from("conversations")
      .select("id")
      .eq("external_thread_id", other)
      .single();
    const text = await sendToConversation(db, {
      orgId: orgA,
      conversationId: conv!.id,
      senderType: "human",
      content: { type: "text", body: "Seguís interesado?" },
    });
    expect(text).toEqual({ ok: false, reason: "window_closed" });

    const { data: tpl } = await db
      .from("message_templates")
      .insert({
        org_id: orgA,
        property_id: propA,
        name: "seguimiento",
        category: "utility",
        status: "approved",
        body: "Hola {{1}}!",
      })
      .select("id")
      .single();
    const viaTemplate = await sendToConversation(db, {
      orgId: orgA,
      conversationId: conv!.id,
      senderType: "human",
      content: { type: "template", templateId: tpl!.id, params: ["Ana"] },
    });
    expect(viaTemplate.ok).toBe(true);
    const { data: msg } = await db
      .from("messages")
      .select("body, pricing_category, cost_micros, meta")
      .eq("id", viaTemplate.ok ? viaTemplate.messageId : "")
      .single();
    expect(msg).toMatchObject({
      body: "Hola Ana!",
      pricing_category: "utility",
      cost_micros: 29_900,
      meta: { template: "seguimiento" },
    });
  });
});

describe("código ref y audio", () => {
  it("el código ref une la visita web con quien escribe y se saca del texto", async () => {
    await db
      .from("tracking_refs")
      .insert({
        org_id: orgA,
        property_id: propA,
        code: "QAWA77",
        anonymous_id: `anon-${id}`,
        click_ids: { fbclid: `FB${id}` },
      });
    await db
      .from("events")
      .insert({
        org_id: orgA,
        anonymous_id: `anon-${id}`,
        name: "page_view",
        dedup_key: `pv-ref-${id}`,
      });
    const from = `54935177${String(parseInt(id, 16) % 100000).padStart(5, "0")}`;
    await processWhatsAppPayload(
      db,
      textPayload({
        pid,
        wamid: `wamid.${id}.ref`,
        from,
        text: "Hola! Quiero consultar ref:QAWA77",
      }),
    );
    const { data: msg } = await db
      .from("messages")
      .select("body, meta, conversations(guest_id)")
      .eq("external_id", `wamid.${id}.ref`)
      .single();
    expect(msg!.body).toBe("Hola! Quiero consultar");
    expect(msg!.meta).toMatchObject({ ref_code: "QAWA77" });
    const { data: ev } = await db
      .from("events")
      .select("guest_id")
      .eq("dedup_key", `pv-ref-${id}`)
      .single();
    expect(ev!.guest_id).toBe(msg!.conversations!.guest_id);
  });

  it("un audio se guarda en el espacio privado y queda transcripto", async () => {
    const path = `${orgA}/qa/${id}.ogg`;
    files.push(path);
    await db.storage
      .from("media")
      .upload(path, new Blob([new Uint8Array(2048)], { type: "audio/ogg" }), {
        contentType: "audio/ogg",
      });
    const r = await processWhatsAppPayload(
      db,
      audioPayload({
        pid,
        wamid: `wamid.${id}.audio`,
        from: waId,
        mediaId: `mock:${path}`,
      }),
    );
    expect(r.toTranscribe).toHaveLength(1);
    const result = await transcribeMessage(db, r.toTranscribe[0]!);
    expect(result!.text).toContain("transcripción simulada");
    const { data: msg } = await db
      .from("messages")
      .select("media_type, media_path, transcript")
      .eq("id", r.toTranscribe[0]!)
      .single();
    expect(msg).toMatchObject({ media_type: "audio", media_path: path });
    expect(msg!.transcript).toBeTruthy();

    const own = await owner.client.storage
      .from("media")
      .createSignedUrl(path, 60);
    expect(own.error).toBeNull();
    const other = await ownerB.client.storage
      .from("media")
      .createSignedUrl(path, 60);
    expect(other.error).not.toBeNull();
  });
});

describe("ruta del webhook", () => {
  it("verifica el token de Meta, rechaza firmas malas y guarda una sola vez", async () => {
    process.env.WHATSAPP_VERIFY_TOKEN = "token-qa";
    process.env.META_APP_SECRET = "secreto-qa";
    const route = await import("@/app/api/webhooks/whatsapp/route");
    const { NextRequest } = await import("next/server");

    const ok = route.GET(
      new NextRequest(
        "http://x/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=token-qa&hub.challenge=123",
      ),
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("123");
    expect(
      route.GET(
        new NextRequest(
          "http://x/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=mal&hub.challenge=1",
        ),
      ).status,
    ).toBe(403);

    const raw = JSON.stringify(
      textPayload({
        pid,
        wamid: `wamid.${id}.route`,
        from: waId,
        text: "Por la ruta",
      }),
    );
    const post = (sig: string) =>
      route.POST(
        new NextRequest("http://x/api/webhooks/whatsapp", {
          method: "POST",
          body: raw,
          headers: { "x-hub-signature-256": sig },
        }),
      );
    expect((await post("sha256=00")).status).toBe(401);
    const first = await post(signBody(raw, "secreto-qa"));
    expect(first.status).toBe(200);
    const second = await post(signBody(raw, "secreto-qa"));
    expect(await second.json()).toMatchObject({ duplicate: true });
    await Promise.all(pending);
    const { count } = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("external_id", `wamid.${id}.route`);
    expect(count).toBe(1);
  });
});
