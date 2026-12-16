// Encola una conversión para cada plataforma. En el outbox van solo ids internos, valor y fecha:
// los datos de la persona se leen y se cifran recién al enviar.
// Si algo falla acá nunca se corta una venta ni un cobro: queda en Sentry.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import {
  CONVERSION_EVENTS,
  conversionDedupKey,
  conversionEventId,
  targetsFor,
  type ConversionEvent,
} from "./mapping";

type Db = SupabaseClient<Database>;

export const ConversionPayload = z.object({
  event: z.enum(CONVERSION_EVENTS),
  event_id: z.string(),
  event_time: z.string(),
  guest_id: z.string().nullable(),
  quote_id: z.string().nullable(),
  opportunity_id: z.string().nullable(),
  conversation_id: z.string().nullable(),
  value_cents: z.number().int().nullable(),
  currency: z.enum(["ARS", "USD"]),
  /** Alojamiento de demostración o pago simulado: nunca llega a una cuenta real del hotel. */
  test: z.boolean(),
});
export type ConversionPayload = z.infer<typeof ConversionPayload>;

export type ConversionInput = {
  event: ConversionEvent;
  orgId: string;
  propertyId: string;
  /** Cotización, o la oportunidad si el evento es un lead calificado. */
  sourceId: string;
  guestId: string | null;
  quoteId?: string | null;
  opportunityId?: string | null;
  conversationId?: string | null;
  valueCents?: number | null;
  currency?: string;
  occurredAt?: Date;
  /** Pago de prueba: se trata como la demo. */
  simulated?: boolean;
};

async function enqueue(db: Db, i: ConversionInput): Promise<void> {
  const { data: p, error } = await db
    .from("properties")
    .select("is_demo, currency")
    .eq("id", i.propertyId)
    .eq("org_id", i.orgId)
    .single();
  if (error) throw error;

  let conversationId = i.conversationId ?? null;
  let valueCents = i.valueCents ?? null;
  if (i.opportunityId && (!conversationId || valueCents === null)) {
    const { data, error: e } = await db
      .from("opportunities")
      .select("conversation_id, estimated_value_cents")
      .eq("id", i.opportunityId)
      .eq("org_id", i.orgId)
      .maybeSingle();
    if (e) throw e;
    conversationId ??= data?.conversation_id ?? null;
    valueCents ??= data?.estimated_value_cents ?? null;
  }
  let fromAd = false;
  if (conversationId) {
    const { data, error: e } = await db
      .from("conversations")
      .select("channel, referral")
      .eq("id", conversationId)
      .eq("org_id", i.orgId)
      .maybeSingle();
    if (e) throw e;
    const referral = data?.referral as { ctwa_clid?: unknown } | null;
    fromAd = data?.channel === "whatsapp" && Boolean(referral?.ctwa_clid);
  }

  const payload: ConversionPayload = {
    event: i.event,
    event_id: conversionEventId(i.event, i.sourceId),
    event_time: (i.occurredAt ?? new Date()).toISOString(),
    guest_id: i.guestId,
    quote_id: i.quoteId ?? null,
    opportunity_id: i.opportunityId ?? null,
    conversation_id: conversationId,
    value_cents: valueCents === null ? null : Number(valueCents),
    currency: (i.currency ?? p.currency) === "USD" ? "USD" : "ARS",
    test: p.is_demo || i.simulated === true,
  };
  const { error: insertError } = await db.from("outbox").upsert(
    targetsFor(i.event, { fromAd }).map((t) => ({
      org_id: i.orgId,
      property_id: i.propertyId,
      kind: t.kind,
      dedup_key: conversionDedupKey(t.platform, i.event, i.sourceId),
      payload,
    })),
    { onConflict: "dedup_key", ignoreDuplicates: true },
  );
  if (insertError) throw insertError;
}

export async function enqueueConversions(
  db: Db,
  input: ConversionInput,
): Promise<void> {
  try {
    await enqueue(db, input);
  } catch (err) {
    console.error("no se pudo encolar la conversión", input.event, err);
    Sentry.captureException(
      err instanceof Error
        ? err
        : new Error("No se pudo encolar la conversión"),
      { tags: { area: "conversiones", evento: input.event } },
    );
  }
}
