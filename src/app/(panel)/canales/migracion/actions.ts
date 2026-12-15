"use server";
// Acciones del asistente de migración: poner o sacar las marcas manuales (reservas futuras
// importadas, channel manager anterior desconectado, disponibilidad verificada). Se guardan en
// properties.settings.migration con la sesión del usuario (RLS: dueño, encargado o Full House).
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  MANUAL_MARKS,
  withMigrationMark,
} from "@/domain/channels/migration-checklist";
import { getPanelContext } from "@/lib/auth";
import { canManage } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";

export type ActionResult<T> =
  { ok: true; value: T } | { ok: false; message: string };

const Input = z.object({
  propertyId: z.uuid(),
  mark: z.enum(MANUAL_MARKS),
  checked: z.boolean(),
});
export type SetMigrationMarkInput = z.input<typeof Input>;

/** Marca o desmarca un paso manual del asistente. */
export async function setMigrationMarkAction(
  input: SetMigrationMarkInput,
): Promise<ActionResult<{ checked: boolean }>> {
  const parsed = Input.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: "Revisá los datos: hay algún campo inválido.",
    };
  const { propertyId, mark, checked } = parsed.data;
  const ctx = await getPanelContext();
  const prop = ctx.properties.find((p) => p.id === propertyId);
  if (!prop || !canManage(ctx, prop.orgId, prop.id))
    return {
      ok: false,
      message:
        "Solo el dueño, el encargado o Full House pueden marcar los pasos de la migración.",
    };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("properties")
    .select("settings")
    .eq("id", propertyId)
    .single();
  if (error || !data)
    return {
      ok: false,
      message:
        "No pudimos leer el alojamiento. Recargá la página y probá de nuevo.",
    };

  const settings = withMigrationMark(
    data.settings,
    mark,
    checked
      ? { at: new Date().toISOString(), by: ctx.user.email || ctx.user.id }
      : null,
  );
  const { error: upError } = await supabase
    .from("properties")
    .update({ settings: settings as NonNullable<Json> })
    .eq("id", propertyId);
  if (upError)
    return {
      ok: false,
      message: "No se pudo guardar la marca. Probá de nuevo en un rato.",
    };

  revalidatePath("/canales/migracion");
  return { ok: true, value: { checked } };
}
