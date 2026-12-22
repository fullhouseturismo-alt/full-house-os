"use server";
// Silenciar un aviso por una semana o volver a mostrarlo.
import { revalidatePath } from "next/cache";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { openFinance } from "@/lib/finance";

export async function snoozeAction(fd: FormData): Promise<FormResult> {
  const o = await openFinance(fd.get("propertyId"));
  const key = String(fd.get("key") ?? "");
  if (!o || !/^[a-z_]+:[\w-]{1,80}$/.test(key))
    return { ok: false, message: NO_MANAGE };
  const off = fd.get("off") === "1";
  const { error } = await o.db.from("alert_states").upsert(
    {
      org_id: o.p.orgId,
      property_id: o.p.id,
      key,
      snoozed_until: off
        ? null
        : new Date(Date.now() + 7 * 86_400_000).toISOString(),
    },
    { onConflict: "property_id,key" },
  );
  if (error)
    return { ok: false, message: "No se pudo guardar. Probá de nuevo." };
  revalidatePath("/avisos");
  return { ok: true };
}
