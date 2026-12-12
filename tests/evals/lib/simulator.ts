// Huésped simulado con Claude (modelo rápido) para la suite personas: escribe el próximo mensaje
// del huésped según su perfil, su objetivo y lo que le contestó el vendedor.
import type Anthropic from "@anthropic-ai/sdk";
import { callClaude, modelFor } from "@/ai/client";
import type { Db } from "../../helpers/supabase";
import type { BotTurn, Simulation } from "./types";

const SYSTEM = (
  s: Simulation,
) => `Hacés de huésped que escribe por WhatsApp a un complejo de cabañas en Villa General Belgrano, Córdoba, para una prueba automática del equipo de reservas. No sos un asistente: sos la persona que consulta.

Quién sos: ${s.persona}
Qué querés: ${s.goal}
Datos de tu viaje (contalos de a poco, como lo haría una persona real, no todo de una): ${s.facts}

Cómo escribís:
- Castellano rioplatense, como en WhatsApp: corto, a veces sin tildes, sin saludos largos.
- Un solo mensaje por vez, de 1 a 3 líneas. Nada de listas.
- No inventes que ya pagaste ni que ya reservaste. No sabés los precios.
- Reaccioná a lo que te contestan: si te preguntan algo, respondelo con tus datos; si te pasan un precio, actuá según tu perfil.
- Si ya conseguiste lo que querías, decidiste no seguir, o te dijeron que te va a escribir una persona, respondé solo FIN.`;

export async function nextGuestMessage(
  db: Db,
  orgId: string,
  s: Simulation,
  turns: BotTurn[],
  index: number,
): Promise<{ text: string; done: boolean; costMicros: number }> {
  // Desde el lado del huésped: lo que dijo él es "assistant" y lo que contestó el hotel es "user".
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content: "(Empezá la conversación con tu primer mensaje.)",
    },
  ];
  for (const t of turns) {
    messages.push({
      role: "assistant",
      content: t.guest.map((g) => g.text).join("\n"),
    });
    messages.push({
      role: "user",
      content: t.replies.join("\n\n") || "(sin respuesta)",
    });
  }
  if (index > 0 && index < s.minTurns)
    messages[messages.length - 1] = {
      role: "user",
      content: `${String(messages.at(-1)!.content)}\n\n(Seguí la charla: todavía no digas FIN.)`,
    };
  const { message, costMicros } = await callClaude(
    { db, orgId, propertyId: null, purpose: "eval_guest_sim" },
    {
      model: modelFor("fast"),
      max_tokens: 300,
      system: [{ type: "text", text: SYSTEM(s) }],
      messages,
      effort: "low",
    },
  );
  const text = message.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n")
    .trim();
  const done = /^FIN\.?$/i.test(text) || /\bFIN\s*$/.test(text);
  return {
    text: done ? "" : text.replace(/^["']|["']$/g, ""),
    done,
    costMicros,
  };
}
