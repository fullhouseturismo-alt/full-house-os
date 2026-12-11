"use server";
// Acciones de la ficha del huésped: unir dos fichas de la misma persona.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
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
