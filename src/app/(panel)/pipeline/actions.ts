"use server";
// Mover una oportunidad de etapa desde el pipeline. El cambio va con la sesión del usuario
// (RLS); el evento se registra con la clave secreta.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { enqueueConversions } from "@/domain/conversions/enqueue";
import { track } from "@/domain/events/track";
import { stageChange } from "@/domain/sales/stage";
import { getPanelContext } from "@/lib/auth";
import { canSell } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const Move = z.object({
  opportunityId: z.uuid(),
  stage: z.enum([
    "new",
    "qualified",
    "quoted",
    "deposit_pending",
    "confirmed",
    "lost",
  ]),
  lostReason: z.string().max(300).nullish(),
});

export type MoveResult = { ok: true } | { ok: false; message: string };

export async function moveOpportunityAction(
  input: z.input<typeof Move>,
): Promise<MoveResult> {
  const parsed = Move.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Datos inválidos." };
  const { opportunityId, stage, lostReason } = parsed.data;

  const ctx = await getPanelContext();
  const supabase = await createClient();
  const { data: opp } = await supabase
    .from("opportunities")
    .select(
      "id, org_id, property_id, guest_id, stage, qualified_at, quoted_at, conversations(channel)",
    )
    .eq("id", opportunityId)
    .maybeSingle();
  if (!opp || !canSell(ctx, opp.org_id, opp.property_id))
    return {
      ok: false,
      message: "No tenés permiso para mover esta oportunidad.",
    };

  const change = stageChange(opp, stage, lostReason);
  if (!change.ok) {
    return change.reason === "lost_reason_required"
      ? { ok: false, message: "Para marcarla como perdida, elegí un motivo." }
      : { ok: true };
  }
  const { error } = await supabase
    .from("opportunities")
    .update({
      ...change.patch,
      owner_type: "human",
      owner_user_id: ctx.user.id,
    })
    .eq("id", opp.id);
  if (error) return { ok: false, message: "No se pudo mover. Probá de nuevo." };

  if (change.event) {
    await track(createServiceClient(), {
      orgId: opp.org_id,
      propertyId: opp.property_id,
      guestId: opp.guest_id,
      name: change.event,
      dedupKey: `${change.event}:${opp.id}:${Date.now()}`,
      source: "panel",
      channel: opp.conversations?.channel ?? null,
      properties: {
        opportunity_id: opp.id,
        lost_reason: change.patch.lost_reason ?? undefined,
      },
    });
    if (change.event === "lead_qualified")
      await enqueueConversions(createServiceClient(), {
        event: change.event,
        orgId: opp.org_id,
        propertyId: opp.property_id,
        sourceId: opp.id,
        opportunityId: opp.id,
        guestId: opp.guest_id,
      });
  }
  revalidatePath("/pipeline");
  return { ok: true };
}
