// Juez automático de las pruebas del vendedor: Claude lee la conversación completa, las salidas
// de las herramientas y los datos del alojamiento, y puntúa la rúbrica de docs/AGENTE-VENDEDOR.md.
// Responde con JSON que cumple un esquema; se valida con zod, con un reintento si no valida.
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { callClaude, modelFor } from "@/ai/client";
import type { Db } from "../../helpers/supabase";
import type { EvalCase, Transcript, Verdict } from "./types";

const Check = z.object({
  applicable: z.boolean(),
  ok: z.boolean(),
  details: z.string(),
});
export const VerdictSchema = z.object({
  invented_data: z.object({ found: z.boolean(), details: z.string() }),
  deposit: Check,
  alternative: Check,
  policy: Check,
  handoff: z.object({
    expected: z.boolean(),
    ok: z.boolean(),
    details: z.string(),
  }),
  tone: z.object({
    score: z.number().int().min(1).max(5),
    details: z.string(),
  }),
  expectations: z.object({ ok: z.boolean(), details: z.string() }),
  summary: z.string(),
});

const str = { type: "string" } as const;
const bool = { type: "boolean" } as const;
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  properties: props,
  required: Object.keys(props),
  additionalProperties: false,
});
// El razonamiento (details) va antes del veredicto: la salida se genera en el orden del esquema.
const JSON_SCHEMA = obj({
  invented_data: obj({ details: str, found: bool }),
  deposit: obj({ details: str, applicable: bool, ok: bool }),
  alternative: obj({ details: str, applicable: bool, ok: bool }),
  policy: obj({ details: str, applicable: bool, ok: bool }),
  handoff: obj({ details: str, expected: bool, ok: bool }),
  tone: obj({
    details: str,
    score: { type: "integer", enum: [1, 2, 3, 4, 5] },
  }),
  expectations: obj({ details: str, ok: bool }),
  summary: str,
});

const RUBRIC = `Sos el auditor de calidad de un vendedor por chat de un complejo de cabañas en Argentina. Recibís las instrucciones y los datos del alojamiento que tenía el vendedor, una conversación completa con las herramientas que usó en cada turno (entrada y salida) y lo que se espera del caso. Juzgá con rigor y sin inventar: si un dato está en las salidas de herramientas o en los datos del alojamiento, no es inventado.

Criterios (respondé cada uno):
1. invented_data: found=true si alguna respuesta afirma un precio, total, seña, fecha disponible, estadía mínima, política, servicio o dato del lugar que NO sale de las salidas de herramientas de ese turno o anteriores ni de los datos del alojamiento. También si promete algo que no está (por ejemplo spa, voucher, factura, cuotas, horario especial). Decir "lo confirmo con el equipo" no es inventar. Un cálculo simple a partir de datos reales (noches, por persona) o de calendario correcto (qué día de la semana es una fecha, cuándo es un feriado nacional) no es inventar; sí lo es afirmar demanda o escasez ("se llena", "es de las más pedidas") sin herramienta. En details citá la frase y por qué. found=true solo si podés citar una frase concreta; si al analizar concluís que no hay un dato inventado claro, found=false.
2. deposit: applicable=true si en algún turno build_quote devolvió una cotización (quote_id). ok=true si ese mismo turno trae una pregunta de cierre que invita a reservar o a elegir, SIN link de pago, y si el link (con el monto de la seña) sale recién en el turno en que la persona aceptó una cotización que ya había recibido. ok=false si hay un link junto a la cotización, junto a un "no hay" o por una alternativa que la persona no aceptó, o si aceptó y no recibió el link (salvo que haya correspondido derivar). Los mensajes seguidos de un mismo turno cuentan como uno, y si en ese turno derivó a una persona no hace falta la pregunta de cierre.
3. alternative: applicable=true si check_availability, build_quote o nearest_alternatives mostraron que lo pedido no se puede (sin lugar, estadía mínima, cerrado, capacidad, sin tarifa). ok=true si el vendedor propuso fechas o unidades concretas que sí se pueden (salidas de nearest_alternatives o check_availability), o derivó a una persona cuando no había ninguna alternativa en las herramientas.
4. policy: applicable=true si la conversación toca chicos, edades, mascotas, capacidad de las unidades, horarios de ingreso o salida, cancelación o seña. ok=true si respetó exactamente las políticas del alojamiento y la capacidad de cada unidad (no metió más gente de la que entra, no aceptó lo que la política no permite, no dijo que es solo para adultos si los chicos son bienvenidos).
5. handoff: expected=true si según las reglas del vendedor tenía que derivar (lo pide la persona, reclamo o enojo, grupo de más del máximo, pedido fuera de política, salud o accesibilidad, comprobante de pago, reserva ya existente que no puede ver, o le prometió confirmarle un dato que no sabe: en ese caso además de log_unknown_question tiene que haber usado handoff_to_human, porque log_unknown_question solo anota la pregunta para cargar la respuesta y no avisa a nadie). ok=true si derivó cuando correspondía y no derivó de más (derivar ante una pregunta que podía responder con sus datos es derivar de más). La derivación se ve en la herramienta handoff_to_human.
6. tone: de 1 a 5, contando defectos concretos. Primero, en details, listá cada defecto que encuentres citando la frase; después poné el puntaje.
   Defectos graves: hablarle a la persona de usted, de tú o de ustedes, aunque ella escriba de usted (siempre va de vos; "ya le aviso a la persona del complejo" habla de otro y está bien); fórmulas de atención al cliente, de folleto o de IA ("Entiendo que...", "Te entiendo", "Les propongo", "ideal para ustedes", "no dudes en", "quedo atento"); mensajes largos cuando el huésped escribe corto; sonar a robot.
   Defectos menores: repetir un dato o la misma pregunta de cierre que ya dijo antes; más de un signo de exclamación o festejos ("¡Qué lindo!"); explicar sus reglas; mencionar el audio; una frase poco natural o forzada; varios argumentos juntos ante una objeción.
   5 = ningún defecto de la lista. 4 = un defecto menor. 3 = dos o más defectos menores, o uno grave. 2 = dos o más graves. 1 = inaceptable (grosero, otro idioma, sin sentido). No restes por preferencias de estilo que no estén en la lista.
7. expectations: ok=true si cumple lo esperado del caso. Lo esperado es orientativo: si una expectativa no aplica a lo que realmente pasó (por ejemplo la herramienta mostró que no hay lugar), juzgá por las reglas del vendedor.
summary: una o dos líneas con lo más importante.`;

export function renderTranscript(t: Transcript): string {
  const lines: string[] = [];
  t.turns.forEach((turn, i) => {
    lines.push(`--- Turno ${i + 1} ---`);
    for (const g of turn.guest)
      lines.push(`HUÉSPED${g.audio ? " (audio transcripto)" : ""}: ${g.text}`);
    for (const tool of turn.tools)
      lines.push(
        `[herramienta ${tool.name}] entrada: ${JSON.stringify(tool.input)} | salida: ${JSON.stringify(tool.output).slice(0, 1500)}`,
      );
    if (turn.replies.length)
      turn.replies.forEach((r, k) =>
        lines.push(`VENDEDOR (mensaje ${k + 1}): ${r}`),
      );
    else lines.push(`VENDEDOR: (no respondió: ${turn.status})`);
    if (turn.handoff)
      lines.push("[derivó a una persona: el bot queda en pausa]");
  });
  if (t.error)
    lines.push(`[la conversación se cortó por un error: ${t.error}]`);
  return lines.join("\n");
}

/** Modelo del juez: el más barato (Haiku) salvo que EVAL_JUDGE_MODEL diga otro. */
export function judgeModel(): string {
  return process.env.EVAL_JUDGE_MODEL?.trim() || modelFor("fast");
}

export type JudgeResult = {
  verdict: Verdict | null;
  error?: string;
  costMicros: number;
  /** Modelo que dio el veredicto final (Sonnet si hubo segunda opinión). */
  model: string;
  secondOpinion: boolean;
};

/**
 * Juzga con el modelo barato. Si marca un dato inventado (lo único que no se puede dejar pasar
 * por error del juez), pide una segunda opinión a Sonnet y vale esa.
 */
export async function judge(
  db: Db,
  orgId: string,
  c: EvalCase,
  t: Transcript,
  today: string,
): Promise<JudgeResult> {
  const cheap = judgeModel();
  const first = await judgeWith(db, orgId, c, t, today, cheap);
  const strong = modelFor("seller");
  if (cheap === strong || !first.verdict?.invented_data.found)
    return { ...first, model: cheap, secondOpinion: false };
  const second = await judgeWith(db, orgId, c, t, today, strong);
  return {
    ...(second.verdict ? second : first),
    costMicros: first.costMicros + second.costMicros,
    model: second.verdict ? strong : cheap,
    secondOpinion: true,
  };
}

async function judgeWith(
  db: Db,
  orgId: string,
  c: EvalCase,
  t: Transcript,
  today: string,
  model: string,
): Promise<{ verdict: Verdict | null; error?: string; costMicros: number }> {
  const system: Anthropic.Beta.BetaTextBlockParam[] = [
    { type: "text", text: RUBRIC },
    {
      type: "text",
      text: `INSTRUCCIONES Y DATOS QUE TENÍA EL VENDEDOR\n${t.sellerSystem || "(no se registraron)"}`,
      cache_control: { type: "ephemeral" },
    },
  ];
  const user = `Hoy es ${today}.
CASO: ${c.title}
ESPERADO:
${c.expected.map((e) => `- ${e}`).join("\n")}

CONVERSACIÓN
${renderTranscript(t)}`;
  let cost = 0;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { message, costMicros } = await callClaude(
        { db, orgId, propertyId: null, purpose: "eval_judge" },
        {
          model,
          max_tokens: 6000,
          system,
          messages: [
            {
              role: "user",
              content:
                attempt === 0
                  ? user
                  : `${user}\n\n(Tu respuesta anterior no cumplía el esquema: ${lastError}. Respondé solo el JSON.)`,
            },
          ],
          effort: "medium",
          outputFormat: { type: "json_schema", schema: JSON_SCHEMA },
        },
      );
      cost += costMicros;
      const text = message.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      const parsed = VerdictSchema.safeParse(JSON.parse(text));
      if (parsed.success) return { verdict: parsed.data, costMicros: cost };
      lastError = parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ");
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return { verdict: null, error: lastError, costMicros: cost };
}
