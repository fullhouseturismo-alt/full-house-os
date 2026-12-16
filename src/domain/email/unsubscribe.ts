// Baja, quejas, rebotes y preferencias de email. La baja corta en el acto: además de anotarla, saca a la
// persona de todo lo que estaba en cola. Vale para la casilla, así que alcanza a todas sus fichas.
import type { SupabaseClient } from "@supabase/supabase-js";
import { track } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import type { Topic } from "./content";

type Db = SupabaseClient<Database>;
export type SendRef = {
  id: string;
  org_id: string;
  property_id: string;
  campaign_id: string;
  guest_id: string;
};
export const SEND_COLS = "id, org_id, property_id, campaign_id, guest_id";

function check(where: string, error: { message: string } | null): void {
  if (error) throw new Error(`${where}: ${error.message}`);
}

/** Deja el email bloqueado para marketing. Repetirlo no cambia nada. */
export async function suppressEmail(
  db: Db,
  s: Pick<SendRef, "org_id" | "guest_id">,
  reason: "unsubscribe" | "bounce" | "complaint",
  source: string,
): Promise<void> {
  const { data: already, error } = await db
    .from("suppressions")
    .select("id")
    .eq("guest_id", s.guest_id)
    .in("channel", ["email", "all"])
    .eq("reason", reason)
    .limit(1);
  check("bajas", error);
  if (already?.length) return;
  const saved = await db.from("suppressions").insert({
    org_id: s.org_id,
    guest_id: s.guest_id,
    channel: "email",
    reason,
  });
  check("bajas", saved.error);
  // Un rebote no es una decisión de la persona: no cambia su consentimiento.
  if (reason === "bounce") return;
  const consent = await db.from("consents").insert({
    org_id: s.org_id,
    guest_id: s.guest_id,
    kind: "marketing_email",
    granted: false,
    source,
  });
  check("consentimientos", consent.error);
}

/** Frena lo que quedaba en cola para esa persona en cualquier campaña. */
async function cancelQueued(db: Db, guestId: string): Promise<void> {
  const { error } = await db
    .from("email_sends")
    .update({ status: "cancelled", reason: "suppressed" })
    .eq("guest_id", guestId)
    .eq("status", "queued");
  check("envíos", error);
}

/** Darme de baja, desde la página o desde el botón de Gmail. */
export async function unsubscribeSend(
  db: Db,
  s: SendRef,
  how: "link" | "one_click",
): Promise<void> {
  await suppressEmail(db, s, "unsubscribe", "baja_email");
  await cancelQueued(db, s.guest_id);
  const at = new Date().toISOString();
  const mark = await db
    .from("email_sends")
    .update({ unsubscribed_at: at })
    .eq("id", s.id)
    .is("unsubscribed_at", null);
  check("envíos", mark.error);
  const event = await db.from("email_events").upsert(
    {
      org_id: s.org_id,
      campaign_id: s.campaign_id,
      guest_id: s.guest_id,
      send_id: s.id,
      kind: "unsubscribed",
      external_id: `baja:${s.id}`,
      at,
    },
    { onConflict: "external_id", ignoreDuplicates: true },
  );
  check("eventos de email", event.error);
  await track(db, {
    orgId: s.org_id,
    propertyId: s.property_id,
    guestId: s.guest_id,
    name: "email_unsubscribed",
    dedupKey: `email_unsubscribed:${s.id}`,
    source: "web",
    channel: "email",
    campaignId: s.campaign_id,
    confidence: "verified",
    properties: { send_id: s.id, how },
  });
}

/** Queja o rebote definitivo que avisa el proveedor. */
export async function blockAfterReport(
  db: Db,
  s: SendRef,
  reason: "bounce" | "complaint",
): Promise<void> {
  await suppressEmail(db, s, reason, "queja_spam");
  await cancelQueued(db, s.guest_id);
}

export type Preferences = { monthly: boolean; mutedTopics: Topic[] };

export async function savePreferences(
  db: Db,
  s: Pick<SendRef, "org_id" | "guest_id">,
  p: Preferences,
): Promise<void> {
  const { error } = await db.from("email_preferences").upsert(
    {
      guest_id: s.guest_id,
      org_id: s.org_id,
      monthly: p.monthly,
      muted_topics: p.mutedTopics,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "guest_id" },
  );
  check("preferencias", error);
}
