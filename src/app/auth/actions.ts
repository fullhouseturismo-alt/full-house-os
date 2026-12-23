"use server";
// Acciones de sesión: terminar el login (alta de administradores) y salir.
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { ensureAgencyAdmin } from "@/lib/agency";
import { createClient } from "@/lib/supabase/server";

export async function finishLogin(): Promise<
  { ok: true } | { ok: false; message: string }
> {
  const user = await getCurrentUser();
  if (!user) {
    return {
      ok: false,
      message: "El link venció o ya se usó. Pedí uno nuevo.",
    };
  }
  await ensureAgencyAdmin(user);
  return { ok: true };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}
