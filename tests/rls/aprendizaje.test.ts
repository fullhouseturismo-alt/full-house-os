// Día 6 contra la base: la extracción actualiza oportunidad, ficha y conversación (con Claude
// simulado), las correcciones de borradores quedan guardadas, "lo que el bot no supo" agrupa y
// su respuesta llega al prompt del vendedor, y las sugerencias se aprueban solo dentro del
// propio hotel. Todo lo que crea se borra al final.
import type Anthropic from "@anthropic-ai/sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ClaudeRequest, Transport } from "@/ai/client";
import { extractConversation } from "@/ai/extract/conversation";
import {
  approveSuggestion,
  rejectSuggestion,
  saveSuggestions,
} from "@/ai/learning/suggestions";
import { answerUnknownQuestion } from "@/ai/learning/unknown-questions";
import { runWeeklyReview } from "@/ai/learning/weekly-review";
import { sellerStaticPrompt } from "@/ai/prompts/seller";
import { loadFacts } from "@/ai/seller/reply";
import {
  emptyEffects,
  runSellerTool,
  type SellerContext,
} from "@/ai/seller/tools";
import { addDays } from "@/domain/booking/stay";
import { ingestMessage } from "@/domain/messaging/inbound";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { decideDraft } from "@/integrations/drafts";
import {
  adminClient,
  createTestUser,
  deleteTestUsers,
  runId,
  type TestUser,
} from "../helpers/supabase";

const db = adminClient();
const id = runId();
let orgA: string;
let orgB: string;
let propA: string;
let owner: TestUser;
let ownerB: TestUser;
let conversationId: string;
let guestId: string;
let opportunityId: string;

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Argentina/Buenos_Aires",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(new Date());
const checkIn = addDays(today, 40);
const checkOut = addDays(today, 43);

function reply(text: string): Anthropic.Beta.BetaMessage {
  return {
    id: `msg_${id}`,
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text, citations: null }],
    stop_reason: "end_turn",
    stop_sequence: null,
    usage: {
      input_tokens: 800,
      output_tokens: 120,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    },
  } as unknown as Anthropic.Beta.BetaMessage;
}

/** Claude simulado: devuelve las respuestas en orden y guarda lo que le pidieron. */
function fakeClaude(...texts: string[]) {
  const calls: ClaudeRequest[] = [];
  const transport: Transport = async (req) => {
    calls.push(req);
    return reply(texts[Math.min(calls.length - 1, texts.length - 1)]!);
  };
  return { transport, calls };
}

const extraction = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    check_in: checkIn,
    check_out: checkOut,
    adults: 2,
    children: 1,
    children_ages: [5],
    occasion: "vacaciones con chicos",
    objections: [{ type: "precio", text: "me parece caro" }],
    intent: "booking",
    sentiment: 1,
    suggested_stage: "qualified",
    summary: "Familia de 2 adultos y un nene de 5, quiere ir en enero.",
    score_adjustment: 3,
    score_adjustment_reason: "Dijo que confirma hoy",
    ...over,
  });

async function guestSays(text: string, i: number) {
  const r = await ingestMessage(db, {
    orgId: orgA,
    propertyId: propA,
    isDemo: true,
    channel: "webchat",
    threadId: `aprendizaje-${id}`,
    identifiers: { anonymous_id: `aprendizaje-${id}` },
    profileName: "Lucía Prueba",
    externalId: `aprendizaje:${id}:${i}`,
    sentAt: new Date(Date.now() + i * 1000).toISOString(),
    text,
  });
  if (r.duplicate) throw new Error("duplicado");
  return r;
}

beforeAll(async () => {
  const { data: orgs, error } = await db
    .from("organizations")
    .insert([
      {
        kind: "client",
        name: `Aprende A ${id}`,
        slug: `aprende-a-${id}`,
        is_demo: true,
      },
      {
        kind: "client",
        name: `Aprende B ${id}`,
        slug: `aprende-b-${id}`,
        is_demo: true,
      },
    ])
    .select("id, slug");
  if (error) throw error;
  orgA = orgs.find((o) => o.slug.startsWith("aprende-a"))!.id;
  orgB = orgs.find((o) => o.slug.startsWith("aprende-b"))!.id;
  const { data: prop } = await db
    .from("properties")
    .insert({
      org_id: orgA,
      name: "Cabañas Prueba",
      slug: `aprende-hotel-${id}`,
      is_demo: true,
    })
    .select("id")
    .single();
  propA = prop!.id;
  owner = await createTestUser(db, "aprende-a");
  ownerB = await createTestUser(db, "aprende-b");
  await db.from("memberships").insert([
    { user_id: owner.id, org_id: orgA, role: "owner" },
    { user_id: ownerB.id, org_id: orgB, role: "owner" },
  ]);
  const first = await guestSays("Hola! Queremos ir en enero", 0);
  conversationId = first.conversationId;
  guestId = first.guestId;
  opportunityId = first.opportunityId!;
  await guestSays(
    "Del 20 al 23, somos 2 adultos y un nene de 5. Me parece un poco caro igual",
    1,
  );
});

afterAll(async () => {
  await deleteTestUsers(db, [owner, ownerB]);
  await db.from("organizations").delete().in("id", [orgA, orgB]);
});

describe("extracción de la conversación", () => {
  it("actualiza oportunidad, ficha, conversación y registra lead_qualified", async () => {
    const claude = fakeClaude(extraction());
    const r = await extractConversation(db, conversationId, {
      transport: claude.transport,
    });
    expect(r.status).toBe("done");
    expect(claude.calls).toHaveLength(1);
    expect(claude.calls[0]!.model).toContain("haiku");
    expect(claude.calls[0]!.outputFormat?.type).toBe("json_schema");

    const { data: opp } = await db
      .from("opportunities")
      .select(
        "stage, check_in, check_out, adults, children, children_ages, occasion, objections, lead_score, score_reasons, qualified_at",
      )
      .eq("id", opportunityId)
      .single();
    expect(opp).toMatchObject({
      stage: "qualified",
      check_in: checkIn,
      check_out: checkOut,
      adults: 2,
      children: 1,
      children_ages: [5],
      occasion: "vacaciones con chicos",
      objections: ["precio"],
    });
    expect(opp!.qualified_at).not.toBeNull();
    expect(opp!.lead_score).toBeGreaterThan(40);
    const codes = (opp!.score_reasons as { code: string }[]).map((x) => x.code);
    expect(codes).toEqual(
      expect.arrayContaining(["dates", "people", "objection_price", "model"]),
    );

    const { data: guest } = await db
      .from("guests")
      .select("has_children, children_ages")
      .eq("id", guestId)
      .single();
    expect(guest).toEqual({ has_children: true, children_ages: [5] });

    const { data: conv } = await db
      .from("conversations")
      .select("summary, intent, sentiment, lead_score, extracted_message_id")
      .eq("id", conversationId)
      .single();
    expect(conv).toMatchObject({
      intent: "booking",
      sentiment: 1,
      lead_score: opp!.lead_score,
    });
    expect(conv!.summary).toContain("Familia");
    expect(conv!.extracted_message_id).not.toBeNull();

    const { count } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgA)
      .eq("name", "lead_qualified");
    expect(count).toBe(1);
    const { data: runs } = await db
      .from("ai_runs")
      .select("purpose, success")
      .eq("conversation_id", conversationId);
    expect(runs).toEqual([{ purpose: "extract_conversation", success: true }]);
  });

  it("no vuelve a extraer si no hay mensajes nuevos", async () => {
    const claude = fakeClaude(extraction());
    expect(
      await extractConversation(db, conversationId, {
        transport: claude.transport,
      }),
    ).toEqual({
      status: "skipped",
      reason: "up_to_date",
    });
    expect(claude.calls).toHaveLength(0);
  });

  it("si la respuesta no valida, reintenta una vez; si vuelve a fallar, queda el error", async () => {
    await guestSays("Perdón, al final somos 3 adultos", 2);
    const ok = fakeClaude("esto no es JSON", extraction({ adults: 3 }));
    const r = await extractConversation(db, conversationId, {
      transport: ok.transport,
    });
    expect(r.status).toBe("done");
    expect(ok.calls).toHaveLength(2);
    const { data: opp } = await db
      .from("opportunities")
      .select("adults")
      .eq("id", opportunityId)
      .single();
    expect(opp!.adults).toBe(3);

    const bad = fakeClaude('{"check_in": 5}');
    const failed = await extractConversation(db, conversationId, {
      transport: bad.transport,
      force: true,
    });
    expect(failed.status).toBe("failed");
    expect(bad.calls).toHaveLength(2);
    const { data: errors } = await db
      .from("ai_runs")
      .select("error")
      .eq("conversation_id", conversationId)
      .eq("success", false);
    expect(errors!.length).toBeGreaterThanOrEqual(3);
    expect(errors!.every((e) => e.error?.startsWith("invalid_output"))).toBe(
      true,
    );
  });

  it("no pisa lo que cargó una persona", async () => {
    await db
      .from("opportunities")
      .update({ owner_type: "human", adults: 4 })
      .eq("id", opportunityId);
    const claude = fakeClaude(extraction({ adults: 2 }));
    await extractConversation(db, conversationId, {
      transport: claude.transport,
      force: true,
    });
    const { data: opp } = await db
      .from("opportunities")
      .select("adults, stage")
      .eq("id", opportunityId)
      .single();
    expect(opp).toEqual({ adults: 4, stage: "qualified" });
  });
});

describe("correcciones de borradores", () => {
  async function draft(body: string) {
    const { data } = await db
      .from("messages")
      .insert({
        org_id: orgA,
        conversation_id: conversationId,
        direction: "out",
        sender_type: "ai",
        body,
        draft_status: "proposed",
        status: "queued",
        meta: { prompt_version: "prueba-1" },
      })
      .select("id")
      .single();
    return data!.id;
  }

  it("descartar y editar guardan la versión del bot y la final", async () => {
    const rejected = await draft("Hola! Tenemos lugar, te paso el precio.");
    expect(
      await decideDraft(db, {
        orgId: orgA,
        messageId: rejected,
        decision: { action: "reject" },
        userId: owner.id,
      }),
    ).toEqual({ ok: true, sent: 0 });
    const edited = await draft("Hola! El desayuno está incluido.");
    const r = await decideDraft(db, {
      orgId: orgA,
      messageId: edited,
      decision: {
        action: "edit",
        body: "Hola Lucía! El desayuno está incluido, de 8 a 10.",
      },
      userId: owner.id,
    });
    expect(r.ok).toBe(true);
    const approved = await draft("Te espero.");
    await decideDraft(db, {
      orgId: orgA,
      messageId: approved,
      decision: { action: "approve" },
      userId: owner.id,
    });

    const { data } = await db
      .from("ai_corrections")
      .select(
        "message_id, kind, draft_text, final_text, corrected_by, prompt_version, property_id",
      )
      .eq("conversation_id", conversationId)
      .order("created_at");
    expect(data).toEqual([
      {
        message_id: rejected,
        kind: "rejected",
        draft_text: "Hola! Tenemos lugar, te paso el precio.",
        final_text: null,
        corrected_by: owner.id,
        prompt_version: "prueba-1",
        property_id: propA,
      },
      {
        message_id: edited,
        kind: "edited",
        draft_text: "Hola! El desayuno está incluido.",
        final_text: "Hola Lucía! El desayuno está incluido, de 8 a 10.",
        corrected_by: owner.id,
        prompt_version: "prueba-1",
        property_id: propA,
      },
    ]);
  });
});

describe("lo que el bot no supo", () => {
  const ctx = (): SellerContext => ({
    db,
    orgId: orgA,
    propertyId: propA,
    propertyName: "Cabañas Prueba",
    currency: "ARS",
    isDemo: true,
    today,
    conversationId,
    channel: "webchat",
    guestId,
    opportunityId,
    settings: botSettingsFrom(null),
    effects: emptyEffects(),
    now: new Date(),
    timezone: "America/Argentina/Buenos_Aires",
    known: [],
  });

  it("agrupa preguntas parecidas y registra bot_unanswered", async () => {
    const a = await runSellerTool(ctx(), "log_unknown_question", {
      question: "¿Tienen cochera techada?",
      topic: "servicios",
    });
    expect(a.isError).toBe(false);
    await runSellerTool(ctx(), "log_unknown_question", {
      question: "tienen cocheras techadas??",
    });
    await runSellerTool(ctx(), "log_unknown_question", {
      question: "¿Se puede hacer asado?",
    });
    const { data } = await db
      .from("bot_unknown_questions")
      .select("question, times_asked, topic, status")
      .eq("property_id", propA)
      .order("created_at");
    expect(data).toEqual([
      {
        question: "¿Tienen cochera techada?",
        times_asked: 2,
        topic: "servicios",
        status: "open",
      },
      {
        question: "¿Se puede hacer asado?",
        times_asked: 1,
        topic: null,
        status: "open",
      },
    ]);
    const { count } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgA)
      .eq("name", "bot_unanswered");
    expect(count).toBe(2);
  });

  it("valida la entrada", async () => {
    const r = await runSellerTool(ctx(), "log_unknown_question", {
      question: "",
    });
    expect(r.isError).toBe(true);
  });

  it("al cargar la respuesta, llega al prompt del vendedor; otro hotel no puede", async () => {
    const { data: q } = await db
      .from("bot_unknown_questions")
      .select("id")
      .eq("property_id", propA)
      .eq("question", "¿Tienen cochera techada?")
      .single();
    const answer = {
      orgId: orgA,
      propertyId: propA,
      questionId: q!.id,
      title: "Cochera",
      content: "Hay cochera techada para 6 autos, sin costo.",
      topic: "servicios",
    };
    expect(
      await answerUnknownQuestion(ownerB.client, {
        ...answer,
        userId: ownerB.id,
      }),
    ).toEqual({
      ok: false,
      reason: "not_found",
    });
    const r = await answerUnknownQuestion(owner.client, {
      ...answer,
      userId: owner.id,
    });
    expect(r.ok).toBe(true);
    const { data: after } = await db
      .from("bot_unknown_questions")
      .select("status, knowledge_item_id, answered_by")
      .eq("id", q!.id)
      .single();
    expect(after).toMatchObject({ status: "answered", answered_by: owner.id });

    const facts = await loadFacts(
      db,
      {
        id: propA,
        name: "Cabañas Prueba",
        city: "Villa General Belgrano",
        timezone: "America/Argentina/Buenos_Aires",
        currency: "ARS",
      },
      "webchat",
      botSettingsFrom(null),
      today,
    );
    expect(sellerStaticPrompt(facts, botSettingsFrom(null))).toContain(
      "Cochera: Hay cochera techada para 6 autos, sin costo.",
    );
  });
});

describe("sugerencias para aprobar", () => {
  async function seed() {
    const saved = await saveSuggestions(db, {
      orgId: orgA,
      propertyId: propA,
      source: "import_text",
      sourceRef: "prueba",
      items: [
        {
          kind: "knowledge",
          topic: "comida",
          title: "Desayuno",
          content: "De 8 a 10 en el quincho.",
          rationale: "texto",
        },
        {
          kind: "policy",
          topic: "pets",
          title: null,
          content: "Se aceptan perros chicos.",
          rationale: "texto",
        },
        {
          kind: "instruction",
          topic: null,
          title: "Saludo",
          content: "Saludar más corto.",
          rationale: "correcciones",
        },
      ],
    });
    expect(saved).toEqual({ ok: true, count: 3 });
    const { data } = await db
      .from("bot_suggestions")
      .select("id, kind")
      .eq("property_id", propA)
      .eq("status", "proposed");
    const byKind = (k: string) => data!.find((s) => s.kind === k)!.id;
    return {
      knowledge: byKind("knowledge"),
      policy: byKind("policy"),
      instruction: byKind("instruction"),
    };
  }

  it("aprobar crea el dato o la política; instrucciones solo quedan aprobadas", async () => {
    const ids = await seed();
    const base = { orgId: orgA, propertyId: propA };
    expect(
      await approveSuggestion(ownerB.client, {
        ...base,
        suggestionId: ids.knowledge,
        userId: ownerB.id,
      }),
    ).toEqual({ ok: false, reason: "not_found" });

    const k = await approveSuggestion(owner.client, {
      ...base,
      suggestionId: ids.knowledge,
      userId: owner.id,
      edits: { title: "Desayuno incluido" },
    });
    expect(k).toMatchObject({ ok: true, kind: "knowledge" });
    const { data: item } = await db
      .from("knowledge_items")
      .select("title, content, topic")
      .eq("id", k.ok ? k.appliedRef! : "")
      .single();
    expect(item).toEqual({
      title: "Desayuno incluido",
      content: "De 8 a 10 en el quincho.",
      topic: "comida",
    });

    const p = await approveSuggestion(owner.client, {
      ...base,
      suggestionId: ids.policy,
      userId: owner.id,
    });
    expect(p).toMatchObject({ ok: true, kind: "policy" });
    const { data: policy } = await db
      .from("policies")
      .select("text")
      .eq("property_id", propA)
      .eq("topic", "pets")
      .single();
    expect(policy!.text).toBe("Se aceptan perros chicos.");

    const i = await approveSuggestion(owner.client, {
      ...base,
      suggestionId: ids.instruction,
      userId: owner.id,
    });
    expect(i).toEqual({ ok: true, kind: "instruction", appliedRef: null });

    const { data: decided } = await db
      .from("bot_suggestions")
      .select("status, decided_by")
      .in("id", Object.values(ids));
    expect(
      decided!.every(
        (d) => d.status === "approved" && d.decided_by === owner.id,
      ),
    ).toBe(true);
    expect(
      await approveSuggestion(owner.client, {
        ...base,
        suggestionId: ids.policy,
        userId: owner.id,
      }),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("descartar no aplica nada", async () => {
    const ids = await seed();
    expect(
      await rejectSuggestion(ownerB.client, {
        propertyId: propA,
        suggestionId: ids.knowledge,
        userId: ownerB.id,
      }),
    ).toBe(false);
    expect(
      await rejectSuggestion(owner.client, {
        propertyId: propA,
        suggestionId: ids.knowledge,
        userId: owner.id,
      }),
    ).toBe(true);
    const { data } = await db
      .from("bot_suggestions")
      .select("status")
      .eq("id", ids.knowledge)
      .single();
    expect(data!.status).toBe("rejected");
  });
});

describe("revisión semanal", () => {
  it("deja sugerencias una sola vez por semana", async () => {
    const claude = fakeClaude(
      JSON.stringify({
        items: [
          {
            kind: "knowledge",
            topic: "comida",
            title: "Horario del desayuno",
            content: "El desayuno es de 8 a 10.",
            rationale: "El equipo lo agregó en 1 corrección.",
          },
        ],
      }),
    );
    const property = { id: propA, org_id: orgA };
    const r = await runWeeklyReview(db, property, {
      transport: claude.transport,
    });
    expect(r).toMatchObject({ status: "done", suggestions: 1 });
    const prompt = JSON.stringify(claude.calls[0]!.messages);
    expect(prompt).toContain("EDITADO");
    expect(prompt).toContain("asado");
    expect(
      await runWeeklyReview(db, property, { transport: claude.transport }),
    ).toEqual({
      status: "skipped",
      reason: "already_done",
    });
    const { count } = await db
      .from("bot_suggestions")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propA)
      .eq("source", "weekly_review");
    expect(count).toBe(1);
  });
});
