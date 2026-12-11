// Alta automática de los administradores de Full House: si el email está en
// AGENCY_ADMIN_EMAILS, al entrar recibe el rol agency_admin en la organización agencia.
import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { agencyAdminEmails, serverEnv } from "@/lib/env";

export const AGENCY_SLUG = "full-house";

export async function ensureAgencyAdmin(user: { id: string; email: string }) {
  const admins = agencyAdminEmails(serverEnv().AGENCY_ADMIN_EMAILS);
  if (!admins.includes(user.email.toLowerCase())) return false;

  const admin = createAdminClient();
  const { data: agency, error } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", AGENCY_SLUG)
    .eq("kind", "agency")
    .single();
  if (error || !agency) throw new Error("No se encontró la organización Full House");

  const { error: upsertError } = await admin.from("memberships").upsert(
    { user_id: user.id, org_id: agency.id, property_id: null, role: "agency_admin" },
    { onConflict: "user_id,org_id,property_id", ignoreDuplicates: true },
  );
  if (upsertError) throw upsertError;
  return true;
}
