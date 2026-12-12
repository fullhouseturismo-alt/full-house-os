// Revisión semanal del vendedor por alojamiento: junta las correcciones del equipo y las
// preguntas sin respuesta de los últimos 7 días, le pide a Claude cambios concretos y los deja
// como sugerencias (fuente weekly_review) para que una persona los apruebe. Nada se aplica solo.
// Una sola revisión por alojamiento y semana.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { modelFor, withinAiBudget, type Transport } from "@/ai/client";
import {
  SUGGESTIONS_SCHEMA,
  WEEKLY_REVIEW_SYSTEM,
} from "@/ai/prompts/learning";
import { callClaudeJson } from "@/ai/structured";
import type { Database } from "@/lib/supabase/database.types";
import { saveSuggestions, SuggestionDraft } from "./suggestions";

type Db = SupabaseClient<Database>;

export type WeeklyReviewOutcome =
  | { status: "skipped"; reason: "nothing_new" | "already_done" | "budget" }
  | { status: "done"; suggestions: number; costMicros: number }
  | { status: "failed"; reason: string };

const MAX_SUGGESTIONS = 10;

/** Clave de la semana: el lunes (AAAA-MM-DD) en hora de Argentina. */
export function weekKey(now: Date): string {
  const local = new Date(
    now.toLocaleString("en-US", { timeZone: "America/Argentina/Buenos_Aires" }),
  );
  const day = (local.getDay() + 6) % 7; // lunes = 0
  local.setDate(local.getDate() - day);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const d = String(local.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function reviewMaterial(
  corrections: {
    kind: string;
    draft_text: string;
    final_text: string | null;
    reason: string | null;
  }[],
  questions: { question: string; topic: string | null; times_asked: number }[],
): string {
  const c = corrections
    .map((x, i) =>
      x.kind === "rejected"
        ? `${i + 1}. DESCARTADO. Bot: "${x.draft_text.slice(0, 500)}"${x.reason ? ` Motivo: ${x.reason}` : ""}`
        : `${i + 1}. EDITADO. Bot: "${x.draft_text.slice(0, 500)}" / Equipo: "${(x.final_text ?? "").slice(0, 500)}"`,
    )
    .join("\n");
  const q = questions
    .map(
      (x) =>
        `- "${x.question.slice(0, 200)}" (${x.times_asked} ${x.times_asked === 1 ? "vez" : "veces"}${x.topic ? `, tema ${x.topic}` : ""})`,
    )
    .join("\n");
  return `CORRECCIONES DE LA SEMANA\n${c || "(ninguna)"}\n\nPREGUNTAS QUE EL BOT NO SUPO\n${q || "(ninguna)"}`;
}

export async function runWeeklyReview(
  db: Db,
  property: { id: string; org_id: string },
  opts: { now?: Date; transport?: Transport } = {},
): Promise<WeeklyReviewOutcome> {
  const now = opts.now ?? new Date();
  const key = `semana-${weekKey(now)}`;
  const since = new Date(now.getTime() - 7 * 86_400_000).toISOString();

  const { count } = await db
    .from("bot_suggestions")
    .select("id", { count: "exact", head: true })
    .eq("property_id", property.id)
    .eq("source", "weekly_review")
    .eq("source_ref", key);
  if (count) return { status: "skipped", reason: "already_done" };

  const [{ data: corrections }, { data: questions }] = await Promise.all([
    db
      .from("ai_corrections")
      .select("kind, draft_text, final_text, reason")
      .eq("property_id", property.id)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(60),
    db
      .from("bot_unknown_questions")
      .select("question, topic, times_asked")
      .eq("property_id", property.id)
      .eq("status", "open")
      .gte("last_asked_at", since)
      .order("times_asked", { ascending: false })
      .limit(40),
  ]);
  if (!corrections?.length && !questions?.length)
    return { status: "skipped", reason: "nothing_new" };
  if (!(await withinAiBudget(db, property.org_id, property.id)))
    return { status: "skipped", reason: "budget" };

  try {
    const r = await callClaudeJson(
      {
        db,
        orgId: property.org_id,
        propertyId: property.id,
        purpose: "weekly_bot_review",
        transport: opts.transport,
      },
      {
        model: modelFor("seller"),
        max_tokens: 6000,
        effort: "low",
        system: [
          {
            type: "text",
            text: WEEKLY_REVIEW_SYSTEM,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages: [
          {
            role: "user",
            content: reviewMaterial(corrections ?? [], questions ?? []),
          },
        ],
        schema: SUGGESTIONS_SCHEMA,
      },
      z.object({ items: z.array(z.unknown()) }),
    );
    const items = r.data.items
      .map((i) => SuggestionDraft.safeParse(i))
      .filter((p) => p.success)
      .map((p) => p.data)
      .slice(0, MAX_SUGGESTIONS);
    const saved = await saveSuggestions(db, {
      orgId: property.org_id,
      propertyId: property.id,
      source: "weekly_review",
      sourceRef: key,
      items,
    });
    if (!saved.ok) return { status: "failed", reason: "no se guardaron" };
    return {
      status: "done",
      suggestions: saved.count,
      costMicros: r.costMicros,
    };
  } catch (err) {
    return {
      status: "failed",
      reason: err instanceof Error ? err.message : "Error desconocido",
    };
  }
}
