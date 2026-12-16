// Lo que abre el huésped desde un email de campaña: ver el email en el navegador, el clic de un botón y
// los datos para la página de baja. La llave es el id del envío, que nadie puede adivinar.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { blocksFrom, linkFor, withUtm } from "@/domain/email/content";
import { emailBrand } from "@/domain/email/settings";
import { SEND_COLS } from "@/domain/email/unsubscribe";
import { track } from "@/domain/events/track";
import { renderCampaign } from "@/emails/campaign";
import type { Database } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import { EMAIL_PROPERTY_COLS, linkContext, sendLinks } from "./email-campaigns";

type Db = SupabaseClient<Database>;

export async function loadSend(raw: Db, sendId: string) {
  if (!z.uuid().safeParse(sendId).success) return null;
  const { data } = await strictReads(raw)
    .from("email_sends")
    .select(
      `${SEND_COLS}, status, guests(first_name), email_campaigns(subject, preview_text, content, topic), properties(${EMAIL_PROPERTY_COLS})`,
    )
    .eq("id", sendId)
    .maybeSingle();
  if (!data?.email_campaigns || !data.properties) return null;
  return {
    send: data,
    campaign: data.email_campaigns,
    property: data.properties,
    brand: emailBrand(data.properties),
    firstName: data.guests?.first_name ?? null,
  };
}
export type LoadedSend = NonNullable<Awaited<ReturnType<typeof loadSend>>>;

export async function sendHtml(s: LoadedSend): Promise<string> {
  const { html } = await renderCampaign({
    brand: s.brand,
    subject: s.campaign.subject ?? "",
    previewText: s.campaign.preview_text ?? "",
    blocks: blocksFrom(s.campaign.content),
    firstName: s.firstName,
    links: sendLinks(s.send.id),
  });
  return html;
}

/** A dónde va el botón `index` de ese email, o null si no existe. */
export function clickTarget(s: LoadedSend, index: number): string | null {
  const target = linkFor(
    blocksFrom(s.campaign.content),
    index,
    linkContext(s.brand),
  );
  return target && withUtm(target, s.send.campaign_id, s.send.id);
}

/** Anota el clic en un envío que salió. */
export async function registerClick(
  db: Db,
  s: LoadedSend,
  index: number,
  url: string,
): Promise<void> {
  if (!["sent", "simulated"].includes(s.send.status)) return;
  const at = new Date().toISOString();
  const { error } = await db.from("email_events").insert({
    org_id: s.send.org_id,
    campaign_id: s.send.campaign_id,
    guest_id: s.send.guest_id,
    send_id: s.send.id,
    kind: "clicked",
    url: url.slice(0, 1000),
    at,
  });
  if (error) throw new Error(`email_events: ${error.message}`);
  const { error: e2 } = await db
    .from("email_sends")
    .update({ clicked_at: at })
    .eq("id", s.send.id)
    .is("clicked_at", null);
  if (e2) throw new Error(`email_sends: ${e2.message}`);
  await track(db, {
    orgId: s.send.org_id,
    propertyId: s.send.property_id,
    guestId: s.send.guest_id,
    name: "email_clicked",
    dedupKey: `email_clicked:${s.send.id}`,
    source: "system",
    channel: "email",
    campaignId: s.send.campaign_id,
    confidence: "verified",
    properties: { send_id: s.send.id, button: index },
  });
}
