// Tarea de prueba: confirma que Trigger.dev corre y puede escribir en la base.
// Deja una línea en audit_log de la organización Full House.
import { logger, task } from "@trigger.dev/sdk";
import { createServiceClient } from "@/lib/supabase/service";

export const hello = task({
  id: "hello",
  maxDuration: 60,
  run: async (payload: { from?: string }) => {
    const db = createServiceClient();
    const { data: agency, error } = await db
      .from("organizations")
      .select("id")
      .eq("slug", "full-house")
      .eq("kind", "agency")
      .single();
    if (error) throw error;

    const { data: row, error: insertError } = await db
      .from("audit_log")
      .insert({
        org_id: agency.id,
        action: "hello",
        entity: "trigger",
        diff: { from: payload.from ?? "trigger.dev", at: new Date().toISOString() },
      })
      .select("id")
      .single();
    if (insertError) throw insertError;

    logger.info("Hola desde Trigger.dev", { auditLogId: row.id });
    return { auditLogId: row.id };
  },
});
