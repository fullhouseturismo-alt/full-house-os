// Salidas estructuradas de Claude (extracción, importador, revisión semanal): se pide JSON con
// esquema, se valida con zod y, si no valida, se reintenta una sola vez. Si vuelve a fallar, la
// corrida queda marcada con error en ai_runs y se lanza StructuredOutputError.
import type Anthropic from "@anthropic-ai/sdk";
import type { z } from "zod";
import { callClaude, type CallContext, type ClaudeRequest } from "./client";

export class StructuredOutputError extends Error {
  constructor(
    public readonly purpose: string,
    detail: string,
  ) {
    super(`Salida inválida de ${purpose}: ${detail}`);
  }
}

function textOf(message: Anthropic.Beta.BetaMessage): string {
  return message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();
}

/** Saca el primer objeto JSON del texto (por si viene envuelto en ```json). */
export function parseJsonText(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("sin JSON");
  return JSON.parse(text.slice(start, end + 1));
}

export type StructuredResult<T> = {
  data: T;
  runId: string | null;
  costMicros: number;
};

export async function callClaudeJson<S extends z.ZodType>(
  ctx: CallContext,
  req: Omit<ClaudeRequest, "outputFormat"> & {
    schema: Record<string, unknown>;
  },
  zodSchema: S,
): Promise<StructuredResult<z.infer<S>>> {
  const { schema, ...rest } = req;
  let cost = 0;
  let lastProblem = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const { message, runId, costMicros } = await callClaude(ctx, {
      ...rest,
      outputFormat: { type: "json_schema", schema },
    });
    cost += costMicros;
    if (message.stop_reason === "refusal") {
      throw new StructuredOutputError(ctx.purpose, "refusal");
    }
    try {
      const parsed = zodSchema.safeParse(parseJsonText(textOf(message)));
      if (parsed.success) return { data: parsed.data, runId, costMicros: cost };
      lastProblem = parsed.error.issues
        .slice(0, 3)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
    } catch (err) {
      lastProblem = err instanceof Error ? err.message : "JSON ilegible";
    }
    if (runId)
      await ctx.db
        .from("ai_runs")
        .update({
          success: false,
          error: `invalid_output: ${lastProblem}`.slice(0, 500),
        })
        .eq("id", runId);
  }
  throw new StructuredOutputError(ctx.purpose, lastProblem);
}
