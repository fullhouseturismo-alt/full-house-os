"use server";
// Guarda lo que contó el huésped sobre cómo los conoció. Si ya hay un anuncio probado, manda ese.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { saveSelfReported, SELF_REPORTED } from "@/domain/attribution/compute";
import { getPanelContext } from "@/lib/auth";
import type { FormResult } from "@/lib/desk";
import { canSell } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export async function selfReportedAction(fd: FormData): Promise<FormResult> {
  const answer = z.enum(SELF_REPORTED).safeParse(fd.get("answer"));
  if (!answer.success) return { ok: false, message: "Elegí una respuesta." };
  const id = z.uuid().safeParse(fd.get("reservationId"));
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: r } = id.success
    ? await db
        .from("reservations")
        .select("id, org_id, property_id, opportunity_id")
        .eq("id", id.data)
        .maybeSingle()
    : { data: null };
  if (!r || !canSell(ctx, r.org_id, r.property_id))
    return {
      ok: false,
      message: "No tenés permiso para cambiar esta reserva.",
    };
  const saved = await saveSelfReported(createServiceClient(), {
    orgId: r.org_id,
    propertyId: r.property_id,
    reservationId: r.id,
    opportunityId: r.opportunity_id,
    answer: answer.data,
  });
  revalidatePath(`/reservas/${r.id}`);
  return {
    ok: true,
    message:
      saved === "better"
        ? "Ya sabíamos de dónde vino: quedó el dato probado."
        : "Guardado.",
  };
}
