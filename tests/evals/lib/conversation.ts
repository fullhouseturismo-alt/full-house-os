// Corre una conversación del vendedor contra el alojamiento de demostración: mete los mensajes
// del huésped por chat web, corre cada turno en piloto automático sin demora y graba lo que hizo
// (respuestas, herramientas con entrada y salida, derivación). Todo lo que crea queda anotado
// para borrarlo al final con cleanup().
import type Anthropic from "@anthropic-ai/sdk";
import { anthropicTransport, type Transport } from "@/ai/client";
import { runSellerTurn } from "@/ai/seller/reply";
import { ingestMessage } from "@/domain/messaging/inbound";
import type { Db } from "../../helpers/supabase";
import { nextGuestMessage } from "./simulator";
import type {
  BotTurn,
  EvalCase,
  GuestMsg,
  ToolCall,
  Transcript,
} from "./types";

export type DemoProperty = { id: string; org_id: string };

export async function demoProperty(db: Db): Promise<DemoProperty> {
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

/** Lo que crearon las pruebas, para borrarlo al final. */
export type Created = { conversations: Set<string>; guests: Set<string> };
export const newCreated = (): Created => ({
  conversations: new Set(),
  guests: new Set(),
});

export async function cleanup(db: Db, created: Created): Promise<void> {
  for (const c of created.conversations) {
    await db.from("bot_unknown_questions").delete().eq("conversation_id", c);
    await db.from("quote_followups").delete().eq("conversation_id", c);
    await db.from("ai_corrections").delete().eq("conversation_id", c);
    await db.from("messages").delete().eq("conversation_id", c);
    await db.from("opportunities").delete().eq("conversation_id", c);
    await db.from("conversations").delete().eq("id", c);
  }
  for (const g of created.guests) {
    await db.from("quote_followups").delete().eq("guest_id", g);
    await db.from("quotes").delete().eq("guest_id", g);
    await db.from("events").delete().eq("guest_id", g);
    await db.from("guest_identities").delete().eq("guest_id", g);
    await db.from("consents").delete().eq("guest_id", g);
    await db.from("opportunities").delete().eq("guest_id", g);
    await db.from("guests").delete().eq("id", g);
  }
  created.conversations.clear();
  created.guests.clear();
}

type Recorded = {
  req: Parameters<Transport>[0];
  res: Anthropic.Beta.BetaMessage;
};

/** Transport que llama a Claude de verdad y guarda cada pedido y respuesta. */
function recorder(): { transport: Transport; calls: Recorded[] } {
  const calls: Recorded[] = [];
  return {
    calls,
    transport: async (req) => {
      const res = await anthropicTransport(req);
      calls.push({ req, res });
      return res;
    },
  };
}

function parseJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return s;
  }
}

/** Herramientas usadas en un turno: cada tool_use de las respuestas con su tool_result. */
function toolsOf(calls: Recorded[]): ToolCall[] {
  const results = new Map<string, { content: unknown; error: boolean }>();
  for (const { req } of calls)
    for (const m of req.messages)
      if (m.role === "user" && Array.isArray(m.content))
        for (const b of m.content)
          if (b.type === "tool_result")
            results.set(b.tool_use_id, {
              content:
                typeof b.content === "string"
                  ? parseJson(b.content)
                  : b.content,
              error: Boolean(b.is_error),
            });
  const out: ToolCall[] = [];
  for (const { res } of calls)
    for (const b of res.content)
      if (b.type === "tool_use") {
        const r = results.get(b.id);
        const output = r?.content ?? null;
        out.push({
          name: b.name,
          input: b.input,
          output,
          error:
            (r?.error ?? false) ||
            (typeof output === "object" &&
              output !== null &&
              "error" in output),
        });
      }
  return out;
}

export type RunContext = {
  db: Db;
  property: DemoProperty;
  runTag: string;
  created: Created;
  /** Suma el costo del huésped simulado (USD en millonésimas). */
  addSimCost: (micros: number) => void;
};

export async function runConversation(
  ctx: RunContext,
  c: EvalCase,
): Promise<Transcript> {
  const { db, property } = ctx;
  const thread = `eval-${ctx.runTag}-${c.id}`;
  const turns: BotTurn[] = [];
  let conversationId = "";
  let sellerSystem = "";
  const fixed = c.turns ?? [];
  const maxTurns = c.simulate ? c.simulate.maxTurns : fixed.length;
  try {
    for (let i = 0; i < maxTurns; i++) {
      let guest: GuestMsg[];
      if (c.simulate) {
        const next = await nextGuestMessage(
          db,
          property.org_id,
          c.simulate,
          turns,
          i,
        );
        ctx.addSimCost(next.costMicros);
        if (next.done && i >= c.simulate.minTurns) break;
        if (!next.text) break;
        guest = [{ text: next.text }];
      } else guest = fixed[i]!;

      for (const [j, g] of guest.entries()) {
        const r = await ingestMessage(db, {
          orgId: property.org_id,
          propertyId: property.id,
          isDemo: true,
          channel: "webchat",
          threadId: thread,
          identifiers: { anonymous_id: thread },
          profileName: "Huésped Prueba",
          externalId: `eval:${ctx.runTag}:${c.id}:${i}:${j}`,
          sentAt: new Date(Date.now() + j).toISOString(),
          text: g.text,
        });
        if (r.duplicate) throw new Error("mensaje duplicado");
        conversationId = r.conversationId;
        ctx.created.conversations.add(r.conversationId);
        ctx.created.guests.add(r.guestId);
        if (g.audio)
          await db
            .from("messages")
            .update({ media_type: "audio", transcript: g.text, body: null })
            .eq("id", r.messageId);
      }
      if (i === 0)
        await db
          .from("conversations")
          .update({ bot_mode_override: "autopilot" })
          .eq("id", conversationId);

      const rec = recorder();
      const outcome = await runSellerTurn(db, conversationId, {
        transport: rec.transport,
        skipDelay: true,
      });
      if (!sellerSystem && rec.calls[0])
        sellerSystem = rec.calls[0].req.system[0]?.text ?? "";
      const replies = "messages" in outcome ? outcome.messages : [];
      const handoff = "handoff" in outcome ? outcome.handoff : false;
      turns.push({
        guest,
        replies,
        status:
          outcome.status === "skipped" || outcome.status === "failed"
            ? `${outcome.status}: ${outcome.reason}`
            : outcome.status,
        handoff,
        tools: toolsOf(rec.calls),
      });
      if (
        outcome.status === "failed" ||
        outcome.status === "skipped" ||
        handoff
      )
        break;
      // El huésped escribe después de la respuesta: evita empates de hora entre mensajes.
      await new Promise((r) => setTimeout(r, 30));
    }
  } catch (err) {
    return {
      caseId: c.id,
      turns,
      sellerSystem,
      sellerCostMicros: await sellerCost(db, conversationId),
      error: err instanceof Error ? err.message : String(err),
    };
  }
  return {
    caseId: c.id,
    turns,
    sellerSystem,
    sellerCostMicros: await sellerCost(db, conversationId),
  };
}

async function sellerCost(db: Db, conversationId: string): Promise<number> {
  if (!conversationId) return 0;
  const { data } = await db
    .from("ai_runs")
    .select("cost_micros")
    .eq("conversation_id", conversationId);
  return (data ?? []).reduce((s, r) => s + Number(r.cost_micros), 0);
}
