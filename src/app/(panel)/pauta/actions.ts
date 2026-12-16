"use server";
// Baja los números y recalcula el origen de las consultas del alojamiento, sin esperar a las 5.30.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { refreshAds } from "@/integrations/ads-refresh";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export async function refreshNowAction(fd: FormData): Promise<FormResult> {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: p } = id.success
    ? await db
        .from("properties")
        .select("id, org_id")
        .eq("id", id.data)
        .maybeSingle()
    : { data: null };
  if (!p || !canManage(ctx, p.org_id, p.id))
    return { ok: false, message: NO_MANAGE };
  const r = await refreshAds(createServiceClient(), { propertyId: p.id });
  revalidatePath("/pauta", "layout");
  const bad = r.accounts.find((a) => a.status === "failed");
  if (bad)
    return {
      ok: false,
      message: `No se pudo bajar una cuenta: ${bad.error ?? "sin detalle"}`,
    };
  const found = r.attribution.created + r.attribution.updated;
  const origin = found
    ? `Se encontró el anuncio de ${found} ${found === 1 ? "consulta" : "consultas"}.`
    : "No hay consultas nuevas con anuncio.";
  return {
    ok: true,
    message: r.accounts.some((a) => a.status === "done")
      ? `Números al día. ${origin}`
      : `${origin} Los números de la plataforma están en modo simulado: no se bajó nada.`,
  };
}
