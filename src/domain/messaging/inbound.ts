// Mensaje entrante de cualquier canal (WhatsApp, Instagram, chat web): un solo camino para
// encontrar al huésped, la conversación y la oportunidad, guardar el mensaje una sola vez y
// registrar los eventos. No llama a servicios externos: el adaptador ya bajó el audio o la imagen.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { track, type TrackInput } from "@/domain/events/track";
import {
  extractRefCode,
  linkRefCode,
  stripRefCode,
} from "@/domain/identity/ref-code";
import { resolveGuest, type Identifiers } from "@/domain/identity/resolve";
import { freeEntryExpiry } from "./window";

type Db = SupabaseClient<Database>;
type Enums = Database["public"]["Enums"];

export type AdReferral = {
  source_id?: string;
  source_type?: string;
  source_url?: string;
  headline?: string;
  body?: string;
  ctwa_clid?: string;
};

export type InboundInput = {
  orgId: string;
  propertyId: string;
  isDemo: boolean;
  channel: Enums["channel"];
  /** Hilo del canal: wa_id en WhatsApp, id del remitente en Instagram, visitante en el chat web. */
  threadId: string;
  identifiers: Identifiers;
  profileName?: string | null;
  externalId: string;
  sentAt: string;
  text: string | null;
  media?: { kind: string; path: string; mime: string } | null;
  referral?: AdReferral | null;
  /**
   * Escribe desde el conserje de su estadía: ya se sabe quién es, no es una consulta de venta (no abre
   * oportunidad) y lo atiende una persona.
   */
  stayGuestId?: string;
};

export type InboundResult =
  | { duplicate: true }
  | {
      duplicate: false;
      messageId: string;
      conversationId: string;
      guestId: string;
      opportunityId: string | null;
      conversationCreated: boolean;
      needsTranscription: boolean;
    };

const OPEN_STAGES: Enums["opportunity_stage"][] = [
  "new",
  "qualified",
  "quoted",
  "deposit_pending",
];

function splitName(name: string | null | undefined) {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  return {
    firstName: parts[0] ?? null,
    lastName: parts.slice(1).join(" ") || null,
    displayName: parts.join(" ") || null,
  };
}

async function adReferral(
  db: Db,
  orgId: string,
  code: string | null,
): Promise<AdReferral | null> {
  if (!code) return null;
  const { data } = await db
    .from("ad_publications")
    .select("external_ad_id, headline")
    .eq("org_id", orgId)
    .eq("ad_code", code)
    .not("external_ad_id", "is", null)
    .maybeSingle();
  return data
    ? {
        source_type: "ad",
        source_id: data.external_ad_id!,
        headline: data.headline,
      }
    : null;
}

export async function ingestMessage(
  db: Db,
  input: InboundInput,
): Promise<InboundResult> {
  const { data: existing } = await db
    .from("messages")
    .select("id")
    .eq("external_id", input.externalId)
    .maybeSingle();
  if (existing) return { duplicate: true };

  const refCode = extractRefCode(input.text);
  const body = input.text && refCode ? stripRefCode(input.text) : input.text;
  // Si Meta no dijo de qué anuncio vino, lo dice el código que el anuncio dejó escrito en el mensaje.
  const referral =
    input.referral && Object.keys(input.referral).length
      ? input.referral
      : await adReferral(db, input.orgId, refCode);

  const guest = input.stayGuestId
    ? { guestId: input.stayGuestId }
    : await resolveGuest(
        db,
        input.orgId,
        {
          ...input.identifiers,
          ctwa_clid: referral?.ctwa_clid ?? input.identifiers.ctwa_clid,
        },
        { ...splitName(input.profileName), isDemo: input.isDemo },
      );

  // Conversación del hilo. Si se cerró, se reabre: es el mismo huésped por el mismo canal.
  let conversationCreated = false;
  const { data: found } = await db
    .from("conversations")
    .select("id, guest_id, referral, status")
    .eq("property_id", input.propertyId)
    .eq("channel", input.channel)
    .eq("external_thread_id", input.threadId)
    .maybeSingle();
  let conversationId = found?.id;
  if (!found) {
    const { data: created, error } = await db
      .from("conversations")
      .insert({
        org_id: input.orgId,
        property_id: input.propertyId,
        guest_id: guest.guestId,
        channel: input.channel,
        external_thread_id: input.threadId,
        referral: (referral ?? null) as Json,
        free_entry_window_expires_at:
          referral?.ctwa_clid && input.channel === "whatsapp"
            ? freeEntryExpiry(new Date(input.sentAt)).toISOString()
            : null,
        is_demo: input.isDemo,
        ...(input.stayGuestId ? { bot_state: "paused_by_human" } : {}),
      })
      .select("id")
      .single();
    if (error?.code === "23505") return ingestMessage(db, input); // otra entrega la creó en paralelo
    if (error) throw error;
    conversationId = created.id;
    conversationCreated = true;
  } else {
    const patch: Database["public"]["Tables"]["conversations"]["Update"] = {};
    if (!found.guest_id) patch.guest_id = guest.guestId;
    if (found.status !== "open") patch.status = "open";
    if (referral && !found.referral) patch.referral = referral as Json;
    if (Object.keys(patch).length)
      await db.from("conversations").update(patch).eq("id", found.id);
  }

  if (refCode)
    await linkRefCode(
      db,
      input.orgId,
      refCode && input.text ? input.text : "",
      guest.guestId,
    );

  const { data: message, error: msgError } = await db
    .from("messages")
    .insert({
      org_id: input.orgId,
      conversation_id: conversationId!,
      direction: "in",
      sender_type: "guest",
      body,
      media_type: input.media?.kind ?? null,
      media_path: input.media?.path ?? null,
      external_id: input.externalId,
      status: "delivered",
      sent_at: input.sentAt,
      meta: {
        ...(refCode ? { ref_code: refCode } : {}),
        ...(input.media ? { mime: input.media.mime } : {}),
      },
    })
    .select("id")
    .single();
  if (msgError?.code === "23505") return { duplicate: true };
  if (msgError) throw msgError;

  // Toda consulta tiene su oportunidad abierta en el pipeline (un huésped alojado no es una consulta).
  const { data: open } = input.stayGuestId
    ? { data: null }
    : await db
        .from("opportunities")
        .select("id")
        .eq("conversation_id", conversationId!)
        .in("stage", OPEN_STAGES)
        .order("created_at", { ascending: false })
        .limit(1);
  let opportunityId = open?.[0]?.id ?? null;
  if (!opportunityId && !input.stayGuestId) {
    const { data: opp, error: oppError } = await db
      .from("opportunities")
      .insert({
        org_id: input.orgId,
        property_id: input.propertyId,
        guest_id: guest.guestId,
        conversation_id: conversationId!,
        is_demo: input.isDemo,
      })
      .select("id")
      .single();
    if (oppError) throw oppError;
    opportunityId = opp.id;
  }

  const common = {
    orgId: input.orgId,
    propertyId: input.propertyId,
    guestId: guest.guestId,
    source:
      input.channel === "webchat"
        ? ("webchat" as const)
        : input.channel === "instagram"
          ? ("instagram" as const)
          : ("whatsapp" as const),
    channel: input.channel,
    occurredAt: input.sentAt,
    clickIds: referral?.ctwa_clid ? { ctwa_clid: referral.ctwa_clid } : {},
    adId: referral?.source_id ?? null,
  };
  const events: TrackInput[] = [
    {
      ...common,
      name: "message_received",
      dedupKey: `msg:${input.externalId}`,
      properties: { conversation_id: conversationId, media: input.media?.kind },
    },
  ];
  if (conversationCreated && !input.stayGuestId) {
    events.unshift({
      ...common,
      name: "conversation_started",
      dedupKey: `conv:${conversationId}`,
      properties: {
        conversation_id: conversationId,
        headline: referral?.headline,
        ref_code: refCode ?? undefined,
      },
    });
  }
  await track(db, events);

  return {
    duplicate: false,
    messageId: message.id,
    conversationId: conversationId!,
    guestId: guest.guestId,
    opportunityId,
    conversationCreated,
    needsTranscription: input.media?.kind === "audio",
  };
}
