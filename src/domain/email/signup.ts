// Alta de contactos desde la web del hotel. Con confirmación, el consentimiento vale recién cuando la
// persona toca el botón del email: así nadie anota la casilla de otro. Queda guardado el texto que vio.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import { normalizeEmail } from "@/domain/identity/normalize";
import { resolveGuest } from "@/domain/identity/resolve";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const signupText = (hotel: string) =>
  `Quiero recibir novedades y propuestas de ${hotel} por email. Puedo darme de baja cuando quiera.`;

export async function createSignup(
  db: Db,
  i: {
    orgId: string;
    propertyId: string;
    email: string;
    firstName: string;
    textShown: string;
    ip: string | null;
  },
): Promise<{ id: string; email: string; isNew: boolean } | null> {
  const email = normalizeEmail(i.email);
  if (!email) return null;
  // Si pidió el alta hace un rato, se usa el mismo pedido: no se le manda otro email.
  const { data: recent, error: e1 } = await db
    .from("email_signups")
    .select("id")
    .eq("property_id", i.propertyId)
    .eq("email", email)
    .eq("status", "pending")
    .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
    .limit(1);
  if (e1) throw new Error(`altas: ${e1.message}`);
  if (recent[0]) return { id: recent[0].id, email, isNew: false };
  const { data, error } = await db
    .from("email_signups")
    .insert({
      org_id: i.orgId,
      property_id: i.propertyId,
      email,
      first_name: i.firstName.trim().slice(0, 80) || null,
      text_shown: i.textShown,
      ip: i.ip,
    })
    .select("id")
    .single();
  if (error) throw new Error(`altas: ${error.message}`);
  return { id: data.id, email, isNew: true };
}

/**
 * Confirma el alta y guarda el consentimiento. `proven` dice si la persona lo confirmó desde su casilla:
 * solo así se levanta una baja anterior. Un rebote o una queja no se levantan nunca.
 */
export async function confirmSignup(
  db: Db,
  s: { id: string; propertyId: string },
  proven: boolean,
  isDemo = false,
): Promise<"confirmed" | "already" | "not_found"> {
  const { data: row, error } = await db
    .from("email_signups")
    .select(
      "id, org_id, property_id, email, first_name, text_shown, ip, status",
    )
    .eq("id", s.id)
    .eq("property_id", s.propertyId)
    .maybeSingle();
  if (error) throw new Error(`altas: ${error.message}`);
  if (!row) return "not_found";
  if (row.status === "confirmed") return "already";

  const { guestId } = await resolveGuest(
    db,
    row.org_id,
    { email: row.email },
    { firstName: row.first_name, isDemo },
  );
  if (proven) {
    const { data: same, error: e1 } = await db
      .from("guests")
      .select("id")
      .eq("org_id", row.org_id)
      .ilike("email", row.email.replace(/[\\%_]/g, "\\$&"));
    if (e1) throw new Error(`huéspedes: ${e1.message}`);
    const { error: e2 } = await db
      .from("suppressions")
      .delete()
      .in("guest_id", [...new Set([guestId, ...same.map((g) => g.id)])])
      .eq("channel", "email")
      .eq("reason", "unsubscribe");
    if (e2) throw new Error(`bajas: ${e2.message}`);
  }
  const consent = await db.from("consents").insert({
    org_id: row.org_id,
    guest_id: guestId,
    kind: "marketing_email",
    granted: true,
    source: proven ? "web_confirmado" : "web",
    text_shown: row.text_shown,
    ip: row.ip,
  });
  if (consent.error)
    throw new Error(`consentimientos: ${consent.error.message}`);
  const done = await db
    .from("email_signups")
    .update({
      status: "confirmed",
      confirmed_at: new Date().toISOString(),
      guest_id: guestId,
    })
    .eq("id", row.id);
  if (done.error) throw new Error(`altas: ${done.error.message}`);
  await track(db, {
    orgId: row.org_id,
    propertyId: row.property_id,
    guestId,
    name: "opt_in_granted",
    dedupKey: `opt_in:email_signup:${row.id}`,
    source: "web",
    channel: "email",
    confidence: "verified",
    properties: { confirmed_by_email: proven },
  });
  return "confirmed";
}
