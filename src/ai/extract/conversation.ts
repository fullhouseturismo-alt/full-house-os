// Extracción de datos de una conversación con el modelo rápido: fechas, personas, edades,
// ocasión, objeciones, intención, sentimiento, etapa sugerida y resumen. Con eso actualiza la
// oportunidad (sin pisar lo que cargó una persona), completa la ficha del huésped, calcula el
// puntaje de lead (reglas por código más un ajuste acotado del modelo) y deja la conversación
// marcada con el último mensaje leído para no repetir el trabajo.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { modelFor, withinAiBudget, type Transport } from "@/ai/client";
import {
  EXTRACT_PROMPT_VERSION,
  EXTRACT_SCHEMA,
  EXTRACT_SYSTEM,
} from "@/ai/prompts/extract";
import { callClaudeJson } from "@/ai/structured";
import { enqueueConversions } from "@/domain/conversions/enqueue";
import { track } from "@/domain/events/track";
import {
  INTENTS,
  OBJECTION_TYPES,
  planExtraction,
  validStay,
} from "@/domain/sales/extraction";
import {
  guestReplyMedianMinutes,
  leadScore,
  type ScoreReason,
} from "@/domain/sales/lead-score";
import { stageChange } from "@/domain/sales/stage";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

const HISTORY_LIMIT = 60;
const TRANSCRIPT_MESSAGES = 40;

const ExtractionSchema = z.object({
  check_in: z.string().nullable(),
  check_out: z.string().nullable(),
  adults: z.number().int().nullable(),
  children: z.number().int().nullable(),
  children_ages: z.array(z.number().int()).max(30),
  occasion: z.string().max(300).nullable(),
  objections: z
    .array(
      z.object({ type: z.enum(OBJECTION_TYPES), text: z.string().max(500) }),
    )
    .max(20),
  intent: z.enum(INTENTS),
  sentiment: z
    .number()
    .int()
    .transform((n) => Math.max(-2, Math.min(2, n))),
  suggested_stage: z.enum(["new", "qualified", "quoted", "lost"]),
  summary: z.string().min(1).max(1500),
  score_adjustment: z.number().int(),
  score_adjustment_reason: z.string().max(300).nullable(),
});
export type ExtractionOutput = z.infer<typeof ExtractionSchema>;

export type ExtractOutcome =
  | {
      status: "skipped";
      reason: "not_found" | "up_to_date" | "budget" | "no_messages";
    }
  | {
      status: "done";
      score: number;
      reasons: ScoreReason[];
      qualified: boolean;
      promptVersion: string;
    }
  | { status: "failed"; reason: string };

export type ExtractOptions = {
  transport?: Transport;
  now?: Date;
  /** Extrae aunque el último mensaje ya se haya leído. */
  force?: boolean;
};

function localDate(now: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function localStamp(iso: string, tz: string): string {
  return new Intl.DateTimeFormat("es-AR", {
    timeZone: tz,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

type Row = {
  id: string;
  direction: string;
  sender_type: string;
  body: string | null;
  media_type: string | null;
  transcript: string | null;
  draft_status: string | null;
  sent_at: string;
};

/** Mensajes que la persona vio de verdad: sin borradores pendientes o descartados. */
function visible(rows: Row[]): Row[] {
  return rows.filter(
    (m) =>
      m.sender_type !== "system" &&
      (m.direction === "in" ||
        !m.draft_status ||
        m.draft_status === "approved" ||
        m.draft_status === "edited"),
  );
}

export function transcriptOf(rows: Row[], tz: string): string {
  return rows
    .slice(-TRANSCRIPT_MESSAGES)
    .map((m) => {
      const who = m.direction === "in" ? "Huésped" : "Hotel";
      const text =
        m.media_type === "audio"
          ? `[audio] ${m.transcript ?? "(sin transcribir)"}`
          : [m.media_type ? `[${m.media_type}]` : null, m.body]
              .filter(Boolean)
              .join(" ");
      return `[${localStamp(m.sent_at, tz)}] ${who}: ${text.slice(0, 600)}`;
    })
    .join("\n");
}

export async function extractConversation(
  db: Db,
  conversationId: string,
  opts: ExtractOptions = {},
): Promise<ExtractOutcome> {
  const now = opts.now ?? new Date();
  const { data: conv } = await db
    .from("conversations")
    .select(
      "id, org_id, property_id, guest_id, channel, extracted_message_id, properties(timezone), guests(has_children, children_ages)",
    )
    .eq("id", conversationId)
    .maybeSingle();
  if (!conv) return { status: "skipped", reason: "not_found" };

  const { data: rows } = await db
    .from("messages")
    .select(
      "id, direction, sender_type, body, media_type, transcript, draft_status, sent_at",
    )
    .eq("conversation_id", conversationId)
    .order("sent_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  const latest = rows?.[0];
  if (!latest) return { status: "skipped", reason: "no_messages" };
  if (!opts.force && conv.extracted_message_id === latest.id)
    return { status: "skipped", reason: "up_to_date" };
  const history = visible([...(rows ?? [])].reverse());
  if (!history.some((m) => m.direction === "in"))
    return { status: "skipped", reason: "no_messages" };
  if (!(await withinAiBudget(db, conv.org_id, conv.property_id)))
    return { status: "skipped", reason: "budget" };

  const tz = conv.properties?.timezone || "America/Argentina/Buenos_Aires";
  const today = localDate(now, tz);

  const { data: opp } = await db
    .from("opportunities")
    .select(
      "id, stage, owner_type, check_in, check_out, adults, children, children_ages, occasion, objections, qualified_at, quoted_at",
    )
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const quotesQuery = db
    .from("quotes")
    .select("id, payment_link")
    .eq("property_id", conv.property_id)
    .limit(20);
  const { data: quotes } = opp
    ? await quotesQuery.eq("opportunity_id", opp.id)
    : conv.guest_id
      ? await quotesQuery.eq("guest_id", conv.guest_id)
      : { data: [] as { id: string; payment_link: string | null }[] };

  let extracted: ExtractionOutput;
  try {
    const r = await callClaudeJson(
      {
        db,
        orgId: conv.org_id,
        propertyId: conv.property_id,
        conversationId,
        purpose: "extract_conversation",
        transport: opts.transport,
      },
      {
        model: modelFor("fast"),
        max_tokens: 1500,
        effort: "low",
        system: [
          {
            type: "text",
            text: EXTRACT_SYSTEM,
            cache_control: { type: "ephemeral" },
          },
          { type: "text", text: `Hoy es ${today} (${tz}).` },
        ],
        messages: [
          {
            role: "user",
            content: `CONVERSACIÓN\n${transcriptOf(history, tz)}`,
          },
        ],
        schema: EXTRACT_SCHEMA,
      },
      ExtractionSchema,
    );
    extracted = r.data;
  } catch (err) {
    return {
      status: "failed",
      reason: err instanceof Error ? err.message : "Error desconocido",
    };
  }

  const plan = planExtraction(
    extracted,
    opp
      ? {
          ...opp,
          objections: opp.objections ?? [],
        }
      : null,
    conv.guests ?? null,
    today,
  );
  const stay = validStay(extracted.check_in, extracted.check_out, today);
  const lastIn = [...history].reverse().find((m) => m.direction === "in");
  const stage = plan.qualify ? "qualified" : (opp?.stage ?? "new");
  const objections = plan.opportunity.objections ?? opp?.objections ?? [];
  const { score, reasons } = leadScore(
    {
      hasDates: plan.hasDates || Boolean(stay),
      hasPeople: plan.hasPeople || (extracted.adults ?? 0) > 0,
      childrenAgesKnown: extracted.children_ages.length > 0,
      hasOccasion: Boolean(
        plan.opportunity.occasion ?? opp?.occasion ?? extracted.occasion,
      ),
      quoteSent: (quotes ?? []).length > 0,
      paymentLinkSent: (quotes ?? []).some((q) => Boolean(q.payment_link)),
      guestReplyMedianMinutes: guestReplyMedianMinutes(history),
      guestMessages: history.filter((m) => m.direction === "in").length,
      objections,
      sentiment: extracted.sentiment,
      daysSinceLastInbound: lastIn
        ? (now.getTime() - new Date(lastIn.sent_at).getTime()) / 86_400_000
        : null,
      stage,
      intent: extracted.intent,
    },
    extracted.score_adjustment,
    extracted.score_adjustment_reason,
  );
  const at = now.toISOString();
  const scoreReasons = reasons as unknown as NonNullable<Json>;

  let qualified = false;
  if (opp) {
    const patch: Database["public"]["Tables"]["opportunities"]["Update"] = {
      ...plan.opportunity,
      lead_score: score,
      score_reasons: scoreReasons,
      extracted_at: at,
    };
    let event: "lead_qualified" | "opportunity_lost" | null = null;
    if (plan.qualify) {
      const change = stageChange(opp, "qualified", null, now);
      if (change.ok) {
        Object.assign(patch, change.patch);
        event = change.event;
        qualified = true;
      }
    }
    await db.from("opportunities").update(patch).eq("id", opp.id);
    if (event === "lead_qualified") {
      await track(db, {
        orgId: conv.org_id,
        propertyId: conv.property_id,
        guestId: conv.guest_id,
        name: "lead_qualified",
        // Misma clave que usa el vendedor: si ya la calificó él, no se duplica.
        dedupKey: `lead_qualified:${opp.id}:ai`,
        source: "system",
        channel: conv.channel,
        properties: { opportunity_id: opp.id, by: "extraction" },
      });
      await enqueueConversions(db, {
        event,
        orgId: conv.org_id,
        propertyId: conv.property_id,
        sourceId: opp.id,
        opportunityId: opp.id,
        guestId: conv.guest_id,
        conversationId,
      });
    }
  }

  if (conv.guest_id && Object.keys(plan.guest).length)
    await db.from("guests").update(plan.guest).eq("id", conv.guest_id);

  await db
    .from("conversations")
    .update({
      summary: extracted.summary.slice(0, 1000),
      intent: extracted.intent,
      sentiment: extracted.sentiment,
      lead_score: score,
      extracted_at: at,
      extracted_message_id: latest.id,
    })
    .eq("id", conversationId);

  return {
    status: "done",
    score,
    reasons,
    qualified,
    promptVersion: EXTRACT_PROMPT_VERSION,
  };
}
