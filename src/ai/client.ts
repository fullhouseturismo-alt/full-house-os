// Única puerta a Claude. Elige el modelo por propósito, corta si el alojamiento pasó su tope
// mensual de IA y registra cada llamada en ai_runs (modelo, tokens, costo, demora, propósito).
// En pruebas se puede inyectar un "transport" que reemplaza a la API.
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { costMicros } from "./pricing";

type Db = SupabaseClient<Database>;

export type ModelKind = "seller" | "fast" | "strategy";

export function modelFor(kind: ModelKind): string {
  if (kind === "seller")
    return process.env.AI_MODEL_SELLER || "claude-sonnet-5-5";
  if (kind === "fast") return process.env.AI_MODEL_FAST || "claude-haiku-5-5";
  return process.env.AI_MODEL_STRATEGY || "claude-opus-5-5";
}

export type ClaudeRequest = {
  model: string;
  max_tokens: number;
  system: Anthropic.Beta.BetaTextBlockParam[];
  messages: Anthropic.Beta.BetaMessageParam[];
  tools?: Anthropic.Beta.BetaToolUnion[];
  effort?: "low" | "medium" | "high";
  /** Salida estructurada: la respuesta viene como JSON que cumple este esquema. */
  outputFormat?: Anthropic.Beta.BetaJSONOutputFormat;
};

/** Hace la llamada real. Las pruebas pasan otro con la misma forma. */
export type Transport = (
  req: ClaudeRequest,
) => Promise<Anthropic.Beta.BetaMessage>;

let sdk: Anthropic | null = null;

export const anthropicTransport: Transport = async (req) => {
  sdk ??= new Anthropic();
  const isHaiku = req.model.includes("haiku");
  return sdk.beta.messages.create({
    model: req.model,
    max_tokens: req.max_tokens,
    system: req.system,
    messages: req.messages,
    tools: req.tools,
    output_config: {
      effort: req.effort ?? "low",
      ...(req.outputFormat ? { format: req.outputFormat } : {}),
    },
    // Si un clasificador de seguridad corta la respuesta, la API la rehace con otro modelo.
    // Haiku no tiene respaldo del lado del servidor.
    ...(isHaiku
      ? {}
      : {
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default" as const,
        }),
  });
};

export class AiBudgetExceeded extends Error {
  constructor() {
    super("El alojamiento llegó a su tope mensual de IA");
  }
}

/** Cotización del dólar para comparar el tope (en la moneda del alojamiento) con el costo (en USD). HIPÓTESIS hasta tener cotización diaria. */
function usdToArs(): number {
  const v = Number(process.env.FX_USD_ARS);
  return Number.isFinite(v) && v > 0 ? v : 1450;
}

/** Gasto de IA del mes calendario (UTC) en millonésimas de dólar. */
export async function aiSpendThisMonth(
  db: Db,
  propertyId: string,
): Promise<number> {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  // Se suma en la base: traer las filas se cortaba en 1000 y el gasto salía corto.
  const { data, error } = await db.rpc("ai_spend_micros", {
    p_property_id: propertyId,
    p_since: start.toISOString(),
  });
  // Si la suma falla no se frena al vendedor (igual que antes), pero queda registrado.
  if (error)
    console.error(`[ai] no se pudo sumar el gasto del mes: ${error.message}`);
  return Number(data ?? 0);
}

/** Tope mensual, en la moneda del alojamiento, pasado a millonésimas de dólar. */
export function budgetLimitMicros(
  cents: number,
  currency: string | undefined,
): number {
  return currency === "USD"
    ? cents * 10_000
    : (cents / 100 / usdToArs()) * 1_000_000;
}

/** true si queda presupuesto. Sin tope cargado, no corta. */
export async function withinAiBudget(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<boolean> {
  const [{ data: budget }, { data: property }] = await Promise.all([
    db
      .from("budgets")
      .select("monthly_limit_cents")
      .eq("org_id", orgId)
      .eq("kind", "ai")
      .or(`property_id.eq.${propertyId},property_id.is.null`)
      .order("property_id", { nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    db.from("properties").select("currency").eq("id", propertyId).single(),
  ]);
  if (!budget) return true;
  return (
    (await aiSpendThisMonth(db, propertyId)) <
    budgetLimitMicros(Number(budget.monthly_limit_cents), property?.currency)
  );
}

export type CallContext = {
  db: Db;
  orgId: string;
  propertyId: string | null;
  conversationId?: string | null;
  purpose: string;
  transport?: Transport;
};

export type CallResult = {
  message: Anthropic.Beta.BetaMessage;
  runId: string | null;
  costMicros: number;
};

/** Una llamada a Claude con registro en ai_runs. Si falla, se registra el error y se relanza. */
export async function callClaude(
  ctx: CallContext,
  req: ClaudeRequest,
): Promise<CallResult> {
  const started = Date.now();
  const transport = ctx.transport ?? anthropicTransport;
  try {
    const message = await transport(req);
    const cost = costMicros(message.model || req.model, message.usage);
    const { data } = await ctx.db
      .from("ai_runs")
      .insert({
        org_id: ctx.orgId,
        property_id: ctx.propertyId,
        conversation_id: ctx.conversationId ?? null,
        purpose: ctx.purpose,
        model: message.model || req.model,
        input_tokens: message.usage.input_tokens,
        output_tokens: message.usage.output_tokens,
        cache_read_tokens: message.usage.cache_read_input_tokens ?? 0,
        cache_write_tokens: message.usage.cache_creation_input_tokens ?? 0,
        cost_micros: cost,
        latency_ms: Date.now() - started,
        success: message.stop_reason !== "refusal",
        error: message.stop_reason === "refusal" ? "refusal" : null,
      })
      .select("id")
      .single();
    return { message, runId: data?.id ?? null, costMicros: cost };
  } catch (err) {
    await ctx.db.from("ai_runs").insert({
      org_id: ctx.orgId,
      property_id: ctx.propertyId,
      conversation_id: ctx.conversationId ?? null,
      purpose: ctx.purpose,
      model: req.model,
      input_tokens: 0,
      output_tokens: 0,
      cost_micros: 0,
      latency_ms: Date.now() - started,
      success: false,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 500),
    });
    throw err;
  }
}
