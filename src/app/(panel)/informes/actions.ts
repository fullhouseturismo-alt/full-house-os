"use server";
// Acciones de Informes: generar el informe de la última semana, guardar a quién se manda y rehacer los
// tipos de huésped.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generatePersonas } from "@/ai/personas/generate";
import { generateWeeklyReport } from "@/integrations/weekly-report";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { openFinance } from "@/lib/finance";
import { rateLimit } from "@/lib/rate-limit";
import type { Json } from "@/lib/supabase/database.types";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });
const SLOW_DOWN = "Ya lo generaste varias veces. Esperá unos minutos.";

export async function generateReportAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  if (!rateLimit(`informe:${o.p.id}`, 5, 15 * 60_000)) return no(SLOW_DOWN);
  try {
    const r = await generateWeeklyReport(createServiceClient(), o.p.id);
    revalidatePath("/informes");
    return {
      ok: true,
      message:
        r.writtenBy === "ai"
          ? "Informe listo."
          : "Informe listo, con el texto de plantilla: la inteligencia artificial no estuvo disponible.",
    };
  } catch (err) {
    console.error(`[informe] ${err instanceof Error ? err.message : "error"}`);
    return no("No se pudo armar el informe. Probá de nuevo en un rato.");
  }
}

export async function saveRecipientsAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const list = String(fd.get("emails") ?? "")
    .split(/[\s,;]+/)
    .filter(Boolean);
  const emails = z.array(z.email()).max(5).safeParse(list);
  if (!emails.success)
    return no("Revisá los emails: hasta 5, separados por coma.");
  const { data: p } = await o.db
    .from("properties")
    .select("settings")
    .eq("id", o.p.id)
    .single();
  const base =
    p?.settings && typeof p.settings === "object" && !Array.isArray(p.settings)
      ? p.settings
      : {};
  const { data, error } = await o.db
    .from("properties")
    .update({
      settings: {
        ...base,
        weekly_report: { emails: emails.data },
      } as NonNullable<Json>,
    })
    .eq("id", o.p.id)
    .select("id");
  if (error || data.length !== 1)
    return no("No se pudo guardar. Probá de nuevo.");
  revalidatePath("/informes");
  return {
    ok: true,
    message: emails.data.length
      ? "Guardado. El próximo informe les llega a ellos."
      : "Guardado. No se manda por email.",
  };
}

export async function generatePersonasAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  if (!rateLimit(`personas:${o.p.id}`, 5, 15 * 60_000)) return no(SLOW_DOWN);
  try {
    const r = await generatePersonas(createServiceClient(), o.p.id);
    revalidatePath("/informes/huespedes");
    return r.personas === 0
      ? no(
          "Todavía no hay suficientes huéspedes. Hacen falta al menos 8 del mismo tipo.",
        )
      : { ok: true, message: `Listo: ${r.personas} tipos de huésped.` };
  } catch (err) {
    console.error(`[personas] ${err instanceof Error ? err.message : "error"}`);
    return no("No se pudieron armar. Probá de nuevo en un rato.");
  }
}
