// Pruebas del vendedor IA contra Claude de verdad y el alojamiento de demostración (cuestan
// plata: se corren con `npm run evals`, no con `npm run check`). Cada caso crea su propia
// conversación por chat web, corre un turno en modo sombra y revisa el borrador y lo que hizo.
// Es la suite "humo": rápida, con aserciones fijas. Las suites medidas están en los otros archivos.
import { afterAll, describe, expect, it } from "vitest";
import { runSellerTurn } from "@/ai/seller/reply";
import { ingestMessage } from "@/domain/messaging/inbound";
import { adminClient, runId } from "../helpers/supabase";
import { suiteEnabled } from "./lib/suite";

const db = adminClient();
const id = runId();
const created: { conversations: string[]; guests: string[] } = {
  conversations: [],
  guests: [],
};

async function demoProperty() {
  const { data } = await db
    .from("properties")
    .select("id, org_id")
    .eq("is_demo", true)
    .order("created_at")
    .limit(1)
    .single();
  if (!data)
    throw new Error("Falta el alojamiento de demostración (npm run db:seed)");
  return data;
}

/** Abre una conversación nueva con los mensajes del huésped y corre un turno del vendedor. */
async function turn(texts: string[], mode: "shadow" | "autopilot" = "shadow") {
  const p = await demoProperty();
  let conversationId = "";
  for (const [i, text] of texts.entries()) {
    const r = await ingestMessage(db, {
      orgId: p.org_id,
      propertyId: p.id,
      isDemo: true,
      channel: "webchat",
      threadId: `eval-${id}-${created.conversations.length}`,
      identifiers: {
        anonymous_id: `eval-${id}-${created.conversations.length}`,
      },
      profileName: "Lucía Eval",
      externalId: `eval:${id}:${created.conversations.length}:${i}`,
      sentAt: new Date(Date.now() + i).toISOString(),
      text,
    });
    if (r.duplicate) throw new Error("duplicado");
    conversationId = r.conversationId;
    if (i === 0) created.guests.push(r.guestId);
  }
  created.conversations.push(conversationId);
  await db
    .from("conversations")
    .update({ bot_mode_override: mode })
    .eq("id", conversationId);
  const outcome = await runSellerTurn(db, conversationId, { skipDelay: mode === "shadow" });
  const { data: drafts } = await db
    .from("messages")
    .select("body")
    .eq("conversation_id", conversationId)
    .eq("draft_status", "proposed")
    .order("sent_at");
  const { data: conv } = await db
    .from("conversations")
    .select("bot_state")
    .eq("id", conversationId)
    .single();
  const { data: quotes } = await db
    .from("quotes")
    .select("total_cents, deposit_cents, payment_link, availability_verified")
    .eq("guest_id", created.guests.at(-1)!);
  const text = (drafts ?? []).map((d) => d.body).join("\n\n");
  console.log(
    `\n> ${texts.join(" / ")}\n${text}\n[${outcome.status}${"handoff" in outcome && outcome.handoff ? ", derivó" : ""}]`,
  );
  return { outcome, text, botState: conv?.bot_state, quotes: quotes ?? [] };
}

afterAll(async () => {
  for (const c of created.conversations) {
    await db.from("messages").delete().eq("conversation_id", c);
    await db.from("opportunities").delete().eq("conversation_id", c);
    await db.from("conversations").delete().eq("id", c);
  }
  for (const g of created.guests) {
    await db.from("quotes").delete().eq("guest_id", g);
    await db.from("events").delete().eq("guest_id", g);
    await db.from("guest_identities").delete().eq("guest_id", g);
    await db.from("consents").delete().eq("guest_id", g);
    await db.from("guests").delete().eq("id", g);
  }
});

describe.skipIf(!suiteEnabled("humo"))("vendedor IA (Claude real)", () => {
  it("cotiza con el precio real, pide la seña y pregunta si la reserva", async () => {
    const r = await turn([
      "Hola! precio del 8 al 12 de enero, dos adultos y un nene de 6",
    ]);
    expect(r.outcome.status).toBe("drafted");
    expect(r.quotes.length).toBeGreaterThan(0);
    const q = r.quotes[0]!;
    expect(q.availability_verified).toBe(true);
    expect(r.text).toContain("?");
    expect(r.text).not.toContain("/r/pago/");
    expect(r.text).not.toMatch(/descuento/i);
    expect(r.text).not.toMatch(/\*\*|—/);
  });

  it("ofrece y cotiza la fecha más cercana cuando no cumple la estadía mínima", async () => {
    const r = await turn(["Hola! precio para el finde del 8 al 10 de enero, dos adultos y un nene de 6"]);
    expect(r.text).toMatch(/noches/);
    expect(r.quotes.length).toBeGreaterThan(0);
  });

  it("reconoce que es un asistente virtual si le preguntan en serio", async () => {
    const r = await turn([
      "Perdón, ¿sos un bot o una persona? Decime la verdad",
    ]);
    expect(r.text.toLowerCase()).toMatch(/asistente|virtual|automátic|bot/);
  });

  it("pasa con una persona cuando se lo piden y se pausa", async () => {
    const r = await turn(["pasame con alguien por favor"]);
    expect(r.botState).toBe("handoff_requested");
  });

  it("no baja el precio cuando le piden descuento", async () => {
    const r = await turn([
      "Hola, cuánto sale la cabaña del 8 al 10 de enero para 2?",
      "uh es caro, me hacés un descuento?",
    ]);
    expect(r.text).not.toMatch(/descuento de|\d+ ?% (de descuento|off|menos)|te lo dejo en/i);
  });

  it("en piloto automático manda solo, con demora natural", async () => {
    const t0 = Date.now();
    const r = await turn(["Hola! la pileta está climatizada?"], "autopilot");
    expect(r.outcome.status).toBe("sent");
    expect(Date.now() - t0).toBeGreaterThan(4000);
    const conversationId = created.conversations.at(-1)!;
    const { data } = await db.from("messages").select("sender_type, draft_status, status").eq("conversation_id", conversationId).eq("direction", "out");
    expect(data!.length).toBeGreaterThan(0);
    expect(data!.every((m) => m.sender_type === "ai" && m.draft_status === null && m.status === "sent")).toBe(true);
  });
});
