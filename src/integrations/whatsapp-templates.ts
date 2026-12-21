// Plantillas de WhatsApp del alojamiento: se mandan a aprobar a Meta y se lee su estado. Sin número
// de WhatsApp conectado (o en modo simulado) no sale nada: la plantilla queda "enviada (simulado)" y
// Meta no la revisa hasta que exista la app. El estado "aprobada" solo lo pone Meta.
import type { SupabaseClient } from "@supabase/supabase-js";
import { templateProblems } from "@/domain/journeys/templates";
import { JOURNEY_TEMPLATES } from "@/domain/journeys/texts";
import type { Database } from "@/lib/supabase/database.types";
import { ensureJourneyTemplates } from "./journeys";
import { createTemplate, isMock, listTemplates } from "./whatsapp/client";

type Db = SupabaseClient<Database>;

export const SIMULATED_PREFIX = "simulado-";

async function whatsappIntegration(db: Db, propertyId: string) {
  const { data } = await db
    .from("integrations")
    .select("id, org_id, property_id, external_ids, secret_id")
    .eq("property_id", propertyId)
    .eq("provider", "whatsapp")
    .maybeSingle();
  return data;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x)) : [];

export type SubmitResult = {
  submitted: number;
  simulated: boolean;
  problems: { name: string; problems: string[] }[];
};

/** Manda a Meta las plantillas en borrador o rechazadas que pasan la revisión. */
export async function submitTemplates(
  db: Db,
  orgId: string,
  propertyId: string,
): Promise<SubmitResult> {
  await ensureJourneyTemplates(db, orgId, propertyId);
  const { data: templates } = await db
    .from("message_templates")
    .select("id, name, language, category, body, examples, status")
    .eq("property_id", propertyId)
    .in("status", ["draft", "rejected"]);
  const integration = await whatsappIntegration(db, propertyId);
  const simulated =
    !integration || isMock(integration) || process.env.WHATSAPP_MODE !== "live";
  const out: SubmitResult = { submitted: 0, simulated, problems: [] };
  for (const t of templates ?? []) {
    const examples = strings(t.examples);
    const problems = templateProblems({ ...t, examples });
    if (problems.length) {
      out.problems.push({ name: t.name, problems });
      continue;
    }
    let metaId = `${SIMULATED_PREFIX}${t.name}`;
    let status = "pending";
    if (!simulated && integration) {
      const r = await createTemplate(db, integration, {
        name: t.name,
        language: t.language,
        category: t.category === "marketing" ? "MARKETING" : "UTILITY",
        body: t.body,
        examples,
        buttons: JOURNEY_TEMPLATES[t.name]?.buttons,
      });
      metaId = r.id;
      status = statusFrom(r.status);
    }
    const { error } = await db
      .from("message_templates")
      .update({
        meta_template_id: metaId,
        status,
        rejected_reason: null,
        submitted_at: new Date().toISOString(),
      })
      .eq("id", t.id);
    if (error) throw new Error(`plantillas: ${error.message}`);
    out.submitted++;
  }
  return out;
}

function statusFrom(meta: string): string {
  const s = meta.toUpperCase();
  if (s === "APPROVED") return "approved";
  if (s === "REJECTED" || s === "DISABLED" || s === "PAUSED") return "rejected";
  return "pending";
}

/** Trae de Meta el estado de las plantillas enviadas (con WhatsApp real). */
export async function syncTemplateStatus(
  db: Db,
  propertyId: string,
): Promise<{ updated: number; simulated: boolean }> {
  const integration = await whatsappIntegration(db, propertyId);
  if (
    !integration ||
    isMock(integration) ||
    process.env.WHATSAPP_MODE !== "live"
  )
    return { updated: 0, simulated: true };
  const remote = await listTemplates(db, integration);
  let updated = 0;
  for (const r of remote) {
    const { data } = await db
      .from("message_templates")
      .update({
        status: statusFrom(r.status),
        meta_template_id: r.id,
        category:
          r.category.toLowerCase() === "marketing" ? "marketing" : "utility",
        last_synced_at: new Date().toISOString(),
      })
      .eq("property_id", propertyId)
      .eq("name", r.name)
      .eq("language", r.language)
      .select("id");
    updated += data?.length ?? 0;
  }
  return { updated, simulated: false };
}
