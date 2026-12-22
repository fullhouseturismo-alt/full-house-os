// Redacta el informe semanal en dos versiones (dueño y técnica) a partir de los datos ya calculados.
// Si el texto trae un número que no está en los datos o una frase prohibida, no se usa.
import { z } from "zod";
import { modelFor, withinAiBudget, type CallContext } from "@/ai/client";
import { cleanText } from "@/ai/seller/filter";
import { callClaudeJson } from "@/ai/structured";
import { wordingProblems } from "@/domain/email/content";
import {
  inventedNumbers,
  ReportText,
  templateReport,
  type ReportFacts,
} from "@/domain/revenue/report";

const SYSTEM = `Escribís el informe semanal de un alojamiento turístico en Argentina. Recibís los datos ya calculados y los contás en dos versiones. Castellano rioplatense con voseo, frases cortas.

VERSIÓN owner: para el dueño, que no sabe de sistemas ni de siglas. Nada de ADR, RevPAR, TRevPAR, funnel ni pickup. Que entienda en un minuto cómo le fue, qué cambió contra la semana anterior y qué tiene que hacer.
VERSIÓN technical: para el equipo de revenue. Puede usar siglas. Relaciona datos entre sí (tarifa contra ocupación, consultas contra señas).

En cada versión:
- title: hasta 8 palabras, con lo más importante de la semana. Sin números.
- summary: 1 o 2 oraciones con lo principal.
- points: de 3 a 5 oraciones, una idea cada una.
- todo: hasta 3 acciones concretas que salgan de PENDIENTES o de un dato flojo. Si no hay ninguna, lista vacía.

REGLAS
- Usá solo los números que recibís, escritos exactamente igual. No calcules diferencias, sumas ni porcentajes nuevos: decí "subió" o "bajó" y poné los dos valores.
- Si un dato es una estimación (etiqueta proxy o hypothesis), que se note: "calculamos que", "aproximadamente".
- Si no sabés por qué cambió algo, no inventes la causa ni la insinúes: un pendiente y un dato que bajó no están relacionados salvo que los datos lo digan.
- Nunca sugieras bajar precios ni hacer descuentos. Para fechas flojas: un paquete, una temática, un regalo de bajo costo.
- Sin guiones largos, sin signos de exclamación, sin "optimizar", "potenciar", "engagement", "sinergia" ni "no es X sino Y".`;

const version = {
  type: "object",
  additionalProperties: false,
  required: ["title", "summary", "points", "todo"],
  properties: {
    title: { type: "string" },
    summary: { type: "string" },
    points: { type: "array", items: { type: "string" } },
    todo: { type: "array", items: { type: "string" } },
  },
};
const Both = z.object({ owner: ReportText, technical: ReportText });

const clean = (t: ReportText): ReportText => ({
  title: cleanText(t.title),
  summary: cleanText(t.summary),
  points: t.points.map(cleanText),
  todo: t.todo.map(cleanText),
});
const texts = (t: ReportText) => [t.title, t.summary, ...t.points, ...t.todo];

export type WrittenReport = {
  owner: ReportText;
  technical: ReportText;
  writtenBy: "ai" | "template";
};

export async function writeReport(
  ctx: Omit<CallContext, "purpose"> & { propertyId: string },
  o: { name: string; period: string; facts: ReportFacts },
): Promise<WrittenReport> {
  const fallback: WrittenReport = {
    owner: templateReport(o.facts, "owner", o.period),
    technical: templateReport(o.facts, "technical", o.period),
    writtenBy: "template",
  };
  if (!(await withinAiBudget(ctx.db, ctx.orgId, ctx.propertyId)))
    return fallback;
  const lines = o.facts.facts.map(
    (f) =>
      `- ${f.label}: ${f.value}${f.before ? ` (semana anterior: ${f.before})` : ""} [${f.confidence}]${f.audience === "technical" ? " [solo technical]" : ""}`,
  );
  const base = `Alojamiento: ${o.name}\nSemana ${o.period}\n\nDATOS\n${lines.join("\n")}\n\nPENDIENTES\n${o.facts.notes.map((x) => `- ${x}`).join("\n") || "(ninguno)"}`;
  let note = "";
  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data } = await callClaudeJson(
        { ...ctx, purpose: "weekly_report" },
        {
          model: modelFor("strategy"),
          max_tokens: 6000,
          effort: "low",
          system: [{ type: "text", text: SYSTEM }],
          messages: [{ role: "user", content: base + note }],
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["owner", "technical"],
            properties: { owner: version, technical: version },
          },
        },
        Both,
      );
      const owner = clean(data.owner);
      const technical = clean(data.technical);
      const all = [...texts(owner), ...texts(technical)];
      const problems = [
        ...inventedNumbers(all, o.facts, o.period).map(
          (n) => `El número ${n} no está en los datos.`,
        ),
        ...wordingProblems(all),
      ];
      if (!problems.length) return { owner, technical, writtenBy: "ai" };
      note = `\n\nUn intento anterior tuvo estos problemas, evitalos:\n${problems.slice(0, 8).join("\n")}`;
    }
  } catch (err) {
    console.error(`[informe] ${err instanceof Error ? err.message : "error"}`);
  }
  return fallback;
}
