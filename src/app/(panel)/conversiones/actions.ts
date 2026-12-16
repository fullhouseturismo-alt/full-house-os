"use server";
// Acciones de Conversiones: mandar ahora lo que está en cola y reenviar una que no salió. Solo dueño,
// encargado o Full House, y siempre dentro del alojamiento elegido.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  dispatchConversions,
  requeueConversion,
  type DispatchTotals,
} from "@/domain/conversions/dispatch";
import { alertDead, conversionPorts } from "@/integrations/conversions";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

async function allowed(fd: FormData): Promise<string | null> {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const { data: p } = await (
    await createClient()
  )
    .from("properties")
    .select("id, org_id")
    .eq("id", id.data)
    .maybeSingle();
  return p && canManage(ctx, p.org_id, p.id) ? p.id : null;
}

async function send(propertyId: string): Promise<DispatchTotals> {
  const db = createServiceClient();
  const t = await dispatchConversions(db, conversionPorts(db), {
    propertyId,
    limit: 100,
    onDead: alertDead,
  });
  revalidatePath("/conversiones");
  return t;
}

const some = (n: number, one: string, many: string) =>
  n ? [`${n} ${n === 1 ? one : many}`] : [];

export async function sendNowAction(fd: FormData): Promise<FormResult> {
  const propertyId = await allowed(fd);
  if (!propertyId) return { ok: false, message: NO_MANAGE };
  const t = await send(propertyId);
  if (!t.taken) return { ok: true, message: "No había nada para enviar." };
  return {
    ok: true,
    message: `Listo: ${[
      ...some(t.sent, "salió", "salieron"),
      ...some(t.skipped, "no se envió", "no se enviaron"),
      ...some(t.retry, "se reintenta sola", "se reintentan solas"),
      ...some(t.dead, "rechazada", "rechazadas"),
    ].join(", ")}.`,
  };
}

export async function resendAction(fd: FormData): Promise<FormResult> {
  const propertyId = await allowed(fd);
  const id = z.uuid().safeParse(fd.get("id"));
  if (!propertyId || !id.success) return { ok: false, message: NO_MANAGE };
  if (!(await requeueConversion(createServiceClient(), propertyId, id.data)))
    return { ok: false, message: "Esa conversión ya salió o está en cola." };
  await send(propertyId);
  return { ok: true, message: "Reenviada. Mirá cómo quedó en la lista." };
}
