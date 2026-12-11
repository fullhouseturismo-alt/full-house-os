// Cambio de etapa de una oportunidad: qué fechas se completan y qué evento se registra.
// Perder exige motivo (también lo exige la base). Lógica pura.
import type { Database } from "@/lib/supabase/database.types";

type Stage = Database["public"]["Enums"]["opportunity_stage"];
type OpportunityUpdate =
  Database["public"]["Tables"]["opportunities"]["Update"];

export const STAGE_ORDER: Stage[] = [
  "new",
  "qualified",
  "quoted",
  "deposit_pending",
  "confirmed",
  "lost",
];

export type StageChange =
  | {
      ok: true;
      patch: OpportunityUpdate;
      event: "lead_qualified" | "opportunity_lost" | null;
    }
  | { ok: false; reason: "lost_reason_required" | "same_stage" };

export function stageChange(
  current: {
    stage: Stage;
    qualified_at: string | null;
    quoted_at: string | null;
  },
  to: Stage,
  lostReason: string | null | undefined,
  now: Date = new Date(),
): StageChange {
  if (current.stage === to) return { ok: false, reason: "same_stage" };
  const at = now.toISOString();
  const reason = lostReason?.trim();
  if (to === "lost" && !reason)
    return { ok: false, reason: "lost_reason_required" };

  const patch: OpportunityUpdate = {
    stage: to,
    lost_reason: to === "lost" ? reason!.slice(0, 300) : null,
    lost_at: to === "lost" ? at : null,
  };
  const rank = STAGE_ORDER.indexOf(to);
  if (rank >= 1 && rank <= 4 && !current.qualified_at) patch.qualified_at = at;
  if (rank >= 2 && rank <= 4 && !current.quoted_at) patch.quoted_at = at;
  patch.won_at = to === "confirmed" ? at : null;

  const event =
    to === "lost"
      ? "opportunity_lost"
      : to === "qualified" && !current.qualified_at
        ? "lead_qualified"
        : null;
  return { ok: true, patch, event };
}
