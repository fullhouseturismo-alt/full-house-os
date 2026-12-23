"use server";
// Acciones de la ficha del huésped: unir dos fichas de la misma persona y borrar sus datos.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { FormResult } from "@/lib/desk";
import { createClient } from "@/lib/supabase/server";

const Merge = z.object({ primary: z.uuid(), secondary: z.uuid() });

/** Une la ficha secundaria dentro de la principal. Queda registrado en audit_log. */
export async function mergeGuestsAction(formData: FormData) {
  const parsed = Merge.safeParse({
    primary: formData.get("primary"),
    secondary: formData.get("secondary"),
  });
  if (!parsed.success) redirect("/huespedes");
  const { primary, secondary } = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("merge_guests", {
    p_primary: primary,
    p_secondary: secondary,
  });
  if (error) {
    const motivo = error.code === "42501" ? "permiso" : "no-se-pudo";
    redirect(`/huespedes/${primary}?error=${motivo}`);
  }
  revalidatePath(`/huespedes/${primary}`);
  redirect(`/huespedes/${primary}?unida=1`);
}

const ERASE_ERROR: Record<string, string> = {
  estadia_abierta:
    "Tiene una reserva vigente. Primero terminá o cancelá esa estadía.",
  sin_permiso:
    "Borrar datos lo puede hacer solo el dueño o el encargado de todos los alojamientos donde estuvo.",
  ya_borrado: "Los datos de esta ficha ya estaban borrados.",
};

/** Borra los datos personales (Ley 25.326). Lo decide y lo registra la base, en un solo paso. */
export async function eraseGuestAction(fd: FormData): Promise<FormResult> {
  const id = z.uuid().safeParse(fd.get("guestId"));
  if (!id.success) return { ok: false, message: "Ficha inválida." };
  if (
    String(fd.get("word") ?? "")
      .trim()
      .toUpperCase() !== "BORRAR"
  )
    return { ok: false, message: "Escribí BORRAR para confirmar." };
  const { error } = await (
    await createClient()
  ).rpc("erase_guest", { p_guest: id.data });
  if (error)
    return {
      ok: false,
      message:
        ERASE_ERROR[error.message] ??
        "No se pudieron borrar los datos. Probá de nuevo.",
    };
  revalidatePath("/huespedes");
  revalidatePath(`/huespedes/${id.data}`);
  return { ok: true, message: "Listo. Los datos personales se borraron." };
}
