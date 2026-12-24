// Sugerencias para aprobar punto por punto (importador de conocimiento y revisión semanal).
// Aprobar un dato crea un knowledge_item; aprobar una política la carga (o reemplaza la del
// mismo tema); aprobar un cambio de instrucciones solo la marca aprobada, porque tocar las
// instrucciones del vendedor exige correr las evals antes de publicar. Nada se aplica solo.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const SUGGESTION_POLICY_TOPICS = [
  "children",
  "pets",
  "cancellation",
  "checkin",
  "checkout",
  "deposit",
  "smoking",
  "parking",
  "age",
  "invoice",
  "installments",
  "other",
] as const;

export const SUGGESTION_LIMITS = { title: 120, content: 2000, policy: 1500 };

const cut = (max: number) =>
  z
    .string()
    .trim()
    .transform((v) => v.slice(0, max));
const cutNullable = (max: number) =>
  cut(max)
    .nullable()
    .transform((v) => v || null);

/** Lo que propone Claude. Los textos largos se recortan en vez de rechazar la respuesta entera. */
export const SuggestionDraft = z.object({
  kind: z.enum(["knowledge", "policy", "instruction"]),
  topic: cutNullable(40),
  title: cutNullable(SUGGESTION_LIMITS.title),
  content: cut(SUGGESTION_LIMITS.content).pipe(z.string().min(1)),
  rationale: cutNullable(500),
});
export type SuggestionDraft = z.output<typeof SuggestionDraft>;

/** Deja una sugerencia lista para guardar: políticas solo con tema válido y textos recortados. */
export function cleanSuggestion(s: SuggestionDraft): SuggestionDraft | null {
  if (s.kind === "policy") {
    const topic = (SUGGESTION_POLICY_TOPICS as readonly string[]).includes(
      s.topic ?? "",
    )
      ? s.topic
      : "other";
    return {
      ...s,
      topic,
      content: s.content.slice(0, SUGGESTION_LIMITS.policy),
    };
  }
  if (s.kind === "knowledge" && !s.title) return null;
  return {
    ...s,
    topic: s.topic || (s.kind === "knowledge" ? "general" : null),
  };
}

export async function saveSuggestions(
  db: Db,
  input: {
    orgId: string;
    propertyId: string;
    source: "import_web" | "import_pdf" | "import_text" | "weekly_review";
    sourceRef: string | null;
    items: SuggestionDraft[];
  },
): Promise<{ ok: true; count: number } | { ok: false }> {
  const rows = input.items
    .map(cleanSuggestion)
    .filter((s): s is SuggestionDraft => s !== null)
    .map((s) => ({
      org_id: input.orgId,
      property_id: input.propertyId,
      source: input.source,
      source_ref: input.sourceRef?.slice(0, 500) ?? null,
      kind: s.kind,
      topic: s.topic,
      title: s.title,
      content: s.content,
      rationale: s.rationale,
    }));
  if (!rows.length) return { ok: true, count: 0 };
  const { data, error } = await db
    .from("bot_suggestions")
    .insert(rows)
    .select("id");
  if (error) return { ok: false };
  return { ok: true, count: data?.length ?? 0 };
}

export type ApproveEdits = { title?: string; content?: string; topic?: string };

export type ApproveResult =
  | {
      ok: true;
      kind: "knowledge" | "policy" | "instruction";
      appliedRef: string | null;
    }
  | { ok: false; reason: "not_found" | "invalid" | "forbidden" };

/** Aprueba una sugerencia (con los cambios que haya hecho la persona) y la aplica si corresponde. */
export async function approveSuggestion(
  db: Db,
  input: {
    orgId: string;
    propertyId: string;
    suggestionId: string;
    userId: string | null;
    edits?: ApproveEdits;
  },
): Promise<ApproveResult> {
  const { data: s } = await db
    .from("bot_suggestions")
    .select("id, kind, topic, title, content, status")
    .eq("id", input.suggestionId)
    .eq("property_id", input.propertyId)
    .maybeSingle();
  if (!s || s.status !== "proposed") return { ok: false, reason: "not_found" };

  const title = (input.edits?.title ?? s.title ?? "").trim();
  const content = (input.edits?.content ?? s.content).trim();
  const topic = (input.edits?.topic ?? s.topic ?? "").trim();
  if (!content) return { ok: false, reason: "invalid" };

  let appliedRef: string | null = null;
  if (s.kind === "knowledge") {
    if (
      !title ||
      title.length > SUGGESTION_LIMITS.title ||
      content.length > SUGGESTION_LIMITS.content
    )
      return { ok: false, reason: "invalid" };
    const { data, error } = await db
      .from("knowledge_items")
      .insert({
        org_id: input.orgId,
        property_id: input.propertyId,
        topic: topic.slice(0, 40) || "general",
        title,
        content,
      })
      .select("id")
      .single();
    if (error || !data) return { ok: false, reason: "forbidden" };
    appliedRef = data.id;
  } else if (s.kind === "policy") {
    if (
      !(SUGGESTION_POLICY_TOPICS as readonly string[]).includes(topic) ||
      content.length > SUGGESTION_LIMITS.policy
    )
      return { ok: false, reason: "invalid" };
    const { data, error } = await db
      .from("policies")
      .upsert(
        {
          org_id: input.orgId,
          property_id: input.propertyId,
          topic,
          text: content,
        },
        { onConflict: "property_id,topic" },
      )
      .select("id")
      .single();
    if (error || !data) return { ok: false, reason: "forbidden" };
    appliedRef = data.id;
  }

  const { data: updated } = await db
    .from("bot_suggestions")
    .update({
      status: "approved",
      title: title || null,
      content,
      topic: topic || null,
      applied_ref: appliedRef,
      decided_by: input.userId,
      decided_at: new Date().toISOString(),
    })
    .eq("id", s.id)
    .eq("status", "proposed")
    .select("id");
  if (!updated?.length) {
    // Otra persona la decidió en el medio: no dejar el dato duplicado.
    if (s.kind === "knowledge" && appliedRef)
      await db.from("knowledge_items").delete().eq("id", appliedRef);
    return { ok: false, reason: "forbidden" };
  }
  return {
    ok: true,
    kind: s.kind as "knowledge" | "policy" | "instruction",
    appliedRef,
  };
}

export async function rejectSuggestion(
  db: Db,
  input: { propertyId: string; suggestionId: string; userId: string | null },
): Promise<boolean> {
  const { data } = await db
    .from("bot_suggestions")
    .update({
      status: "rejected",
      decided_by: input.userId,
      decided_at: new Date().toISOString(),
    })
    .eq("id", input.suggestionId)
    .eq("property_id", input.propertyId)
    .eq("status", "proposed")
    .select("id");
  return Boolean(data?.length);
}
