"use server";
// Pregunta al copiloto sobre los números del alojamiento elegido. La consulta corre con un rol de solo
// lectura que ve únicamente ese alojamiento; la charla queda guardada para quien preguntó.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { askCopilot, CopilotAnswer } from "@/ai/copilot/ask";
import { toLocalDateString } from "@/lib/dates";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { openFinance } from "@/lib/finance";
import { rateLimit } from "@/lib/rate-limit";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });

export async function askAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const question = z
    .string()
    .trim()
    .min(4)
    .max(600)
    .safeParse(fd.get("question"));
  if (!question.success) return no("Escribí tu pregunta, de hasta 600 letras.");
  if (!rateLimit(`copiloto:${o.ctx.user.id}`, 20, 10 * 60_000))
    return no("Hiciste muchas preguntas seguidas. Esperá unos minutos.");
  const { data: last } = await o.db
    .from("copilot_questions")
    .select("question, answer")
    .eq("property_id", o.p.id)
    .gte("created_at", new Date(Date.now() - 60 * 60_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(4);
  const service = createServiceClient();
  const r = await askCopilot(service, {
    orgId: o.p.orgId,
    propertyId: o.p.id,
    propertyName: o.p.name,
    question: question.data,
    today: toLocalDateString(new Date()),
    history: (last ?? []).reverse().flatMap((x) => {
      const a = CopilotAnswer.safeParse(x.answer);
      return a.success ? [{ question: x.question, answer: a.data.answer }] : [];
    }),
  });
  if (r.status === "budget")
    return no(
      "Se terminó el presupuesto de inteligencia artificial de este mes. El tope se cambia en Costos y comisiones.",
    );
  if (r.status === "failed") {
    console.error(`[copiloto] ${r.reason}`);
    return no("No pude armar la respuesta. Probá preguntarlo de otra forma.");
  }
  const { error } = await service.from("copilot_questions").insert({
    org_id: o.p.orgId,
    property_id: o.p.id,
    user_id: o.ctx.user.id,
    question: question.data,
    answer: r.answer as unknown as NonNullable<Json>,
    queries: r.queries as unknown as NonNullable<Json>,
  });
  if (error) return no("No se pudo guardar la respuesta. Probá de nuevo.");
  revalidatePath("/copiloto");
  return { ok: true };
}
