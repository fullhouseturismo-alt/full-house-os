// Importador de conocimiento: con el texto, la página web o el PDF que pasa el hotel, Claude
// arma borradores de datos (knowledge_items) y políticas, que quedan como sugerencias para que
// una persona los apruebe punto por punto. No aplica nada.
import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { modelFor, type Transport } from "@/ai/client";
import { IMPORT_SYSTEM, SUGGESTIONS_SCHEMA } from "@/ai/prompts/learning";
import { callClaudeJson } from "@/ai/structured";
import type { Database } from "@/lib/supabase/database.types";
import { SuggestionDraft } from "./suggestions";

type Db = SupabaseClient<Database>;

/** El PDF viaja en el formulario: Vercel corta los pedidos en 4,5 MB y el panel acepta 4 MB. */
export const MAX_PDF_BYTES = 3_500_000;
export const MAX_TEXT_CHARS = 60_000;
export const MAX_ITEMS = 40;

export type ImportSource =
  | { kind: "text"; text: string }
  | { kind: "web"; url: string; title: string | null; text: string }
  | { kind: "pdf"; filename: string; base64: string };

const Items = z.object({ items: z.array(z.unknown()) });

/** Se queda con los puntos que validan; uno mal armado no tira abajo el resto. */
export function validItems(raw: unknown[]): SuggestionDraft[] {
  return raw
    .map((r) => SuggestionDraft.safeParse(r))
    .filter((r) => r.success)
    .map((r) => r.data)
    .filter((s) => s.kind !== "instruction")
    .slice(0, MAX_ITEMS);
}

function alreadyKnown(
  knowledge: { title: string; content: string }[],
  policies: { topic: string; text: string }[],
): string {
  const k = knowledge
    .map((i) => `- ${i.title}: ${i.content.slice(0, 200)}`)
    .join("\n");
  const p = policies
    .map((i) => `- Política ${i.topic}: ${i.text.slice(0, 200)}`)
    .join("\n");
  return [k, p].filter(Boolean).join("\n") || "- (nada cargado todavía)";
}

export async function draftKnowledgeFromSource(
  db: Db,
  input: {
    orgId: string;
    propertyId: string;
    propertyName: string;
    source: ImportSource;
    transport?: Transport;
  },
): Promise<{ items: SuggestionDraft[]; costMicros: number }> {
  const [{ data: knowledge }, { data: policies }] = await Promise.all([
    db
      .from("knowledge_items")
      .select("title, content")
      .eq("property_id", input.propertyId)
      .limit(200),
    db
      .from("policies")
      .select("topic, text")
      .eq("property_id", input.propertyId),
  ]);

  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  const s = input.source;
  if (s.kind === "pdf") {
    content.push({
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: s.base64 },
      title: s.filename.slice(0, 200),
    });
    content.push({
      type: "text",
      text: "MATERIAL: el PDF de arriba, que pasó el hotel.",
    });
  } else if (s.kind === "web") {
    content.push({
      type: "text",
      text: `MATERIAL: página ${s.url}${s.title ? ` ("${s.title}")` : ""}\n<material>\n${s.text.slice(0, MAX_TEXT_CHARS)}\n</material>`,
    });
  } else {
    content.push({
      type: "text",
      text: `MATERIAL: texto que pegó el hotel\n<material>\n${s.text.slice(0, MAX_TEXT_CHARS)}\n</material>`,
    });
  }
  content.push({
    type: "text",
    text: `ALOJAMIENTO: ${input.propertyName}\nLO QUE YA SABE EL VENDEDOR:\n${alreadyKnown(knowledge ?? [], policies ?? [])}`,
  });

  const r = await callClaudeJson(
    {
      db,
      orgId: input.orgId,
      propertyId: input.propertyId,
      purpose: "knowledge_import",
      transport: input.transport,
    },
    {
      model: modelFor("seller"),
      max_tokens: 12000,
      effort: "low",
      system: [
        {
          type: "text",
          text: IMPORT_SYSTEM,
          cache_control: { type: "ephemeral" },
        },
      ],
      messages: [{ role: "user", content }],
      schema: SUGGESTIONS_SCHEMA,
    },
    Items,
  );
  return { items: validItems(r.data.items), costMicros: r.costMicros };
}
