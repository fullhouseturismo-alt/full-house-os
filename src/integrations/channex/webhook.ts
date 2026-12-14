// Reservas de Channex: avisos del webhook y lectura de respaldo del feed. Las dos entradas guardan
// cada revisión una sola vez en webhook_events (proveedor "channex", id "revision:<id>"), así el
// aviso y el feed nunca la procesan dos veces. El cuerpo del aviso solo se usa como puntero: la
// revisión se pide a la API con nuestra clave. Se confirma la recepción (ack) solo después de
// guardar bien; si el ack falla, la revisión vuelve por el feed y se confirma sin repetir nada.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  applyBookingRevision,
  type ChannelNotices,
  type RevisionOutcome,
} from "@/domain/channels/channex-bookings";
import type { ChannexPort } from "@/domain/channels/channex-port";
import type { Database, Json } from "@/lib/supabase/database.types";
import { storeWebhookEvent } from "@/integrations/whatsapp/process";
import {
  RevisionSchema,
  WebhookBodySchema,
  type BookingRevision,
} from "./types";

type Db = SupabaseClient<Database>;

export const PROVIDER = "channex";

/** Lo que se guarda en webhook_events.payload. */
export type StoredChannexEvent = {
  source: "webhook" | "feed";
  event: string;
  property_id: string | null;
  booking_id: string | null;
  revision_id: string | null;
  timestamp: string | null;
  /** La revisión completa cuando vino del feed. */
  revision?: Json;
  body?: Json;
};

export function storedFromWebhook(body: unknown): StoredChannexEvent | null {
  const parsed = WebhookBodySchema.safeParse(body);
  if (!parsed.success) return null;
  const b = parsed.data;
  return {
    source: "webhook",
    event: b.event,
    property_id: b.payload?.property_id ?? b.property_id ?? null,
    booking_id: b.payload?.booking_id ?? null,
    revision_id: b.payload?.revision_id ?? null,
    timestamp: b.timestamp ?? null,
    body: body as Json,
  };
}

/** Id único para webhook_events: la revisión si la hay; si no, evento + propiedad + momento. */
export function externalIdFor(e: StoredChannexEvent): string {
  if (e.revision_id) return `revision:${e.revision_id}`;
  return `${e.event}:${e.property_id ?? "-"}:${e.timestamp ?? Date.now()}`;
}

export type ProcessDeps = { port: ChannexPort; notices: ChannelNotices };

export type StoredOutcome =
  | RevisionOutcome
  | { status: "acked_again" }
  | { status: "noted"; event: string };

async function markProcessed(db: Db, id: string, error: string | null) {
  await db
    .from("webhook_events")
    .update({ processed_at: new Date().toISOString(), error })
    .eq("id", id);
}

/** Procesa un evento guardado. Devuelve null si ya estaba procesado. */
export async function processStoredChannexEvent(
  db: Db,
  eventId: string,
  deps: ProcessDeps,
): Promise<StoredOutcome | null> {
  const { data: ev } = await db
    .from("webhook_events")
    .select("id, payload, processed_at")
    .eq("id", eventId)
    .eq("provider", PROVIDER)
    .maybeSingle();
  if (!ev || ev.processed_at) return null;
  const stored = ev.payload as unknown as StoredChannexEvent;
  try {
    if (!stored.revision_id) {
      // Avisos que no son reservas (errores de sincronización de una OTA, etc.): se anotan.
      if (
        /sync_error|rate_error|sync_warning/.test(stored.event) &&
        stored.property_id
      )
        await db
          .from("channel_connections")
          .update({ last_error: `Channex avisó ${stored.event}` })
          .eq("provider", "channex")
          .eq("external_property_id", stored.property_id);
      await markProcessed(db, ev.id, null);
      return { status: "noted", event: stored.event };
    }
    const fromFeed = stored.revision
      ? RevisionSchema.safeParse(stored.revision)
      : null;
    const revision: BookingRevision = fromFeed?.success
      ? fromFeed.data
      : await deps.port.getBookingRevision(stored.revision_id);
    const outcome = await applyBookingRevision(db, revision, deps.notices);
    if (outcome.status === "unmapped") {
      await db
        .from("webhook_events")
        .update({ error: `Sin mapeo: ${outcome.reason}` })
        .eq("id", ev.id);
      return outcome;
    }
    const shouldAck = outcome.status === "processed" || outcome.ack;
    let ackError: string | null = null;
    if (shouldAck) {
      try {
        await deps.port.ackBookingRevision(revision.id);
      } catch (err) {
        ackError = `Guardada, ack pendiente: ${err instanceof Error ? err.message : String(err)}`;
      }
    }
    await markProcessed(
      db,
      ev.id,
      outcome.status === "ignored" ? `Ignorado: ${outcome.reason}` : ackError,
    );
    return outcome;
  } catch (err) {
    await db
      .from("webhook_events")
      .update({
        error:
          err instanceof Error
            ? err.message.slice(0, 1000)
            : "Error desconocido",
      })
      .eq("id", ev.id);
    throw err;
  }
}

/** Guarda una revisión del feed (o la encuentra) y la procesa o la vuelve a confirmar. */
async function ingestFeedRevision(
  db: Db,
  revision: BookingRevision,
  deps: ProcessDeps,
): Promise<StoredOutcome | null> {
  const stored: StoredChannexEvent = {
    source: "feed",
    event: `booking_${revision.attributes.status}`,
    property_id: revision.attributes.property_id,
    booking_id: revision.attributes.booking_id,
    revision_id: revision.id,
    timestamp: revision.attributes.inserted_at ?? null,
    revision: revision as unknown as Json,
  };
  const saved = await storeWebhookEvent(
    db,
    PROVIDER,
    externalIdFor(stored),
    stored as unknown as NonNullable<Json>,
  );
  let id: string;
  if (saved.duplicate) {
    const { data } = await db
      .from("webhook_events")
      .select("id, processed_at, error")
      .eq("provider", PROVIDER)
      .eq("external_id", externalIdFor(stored))
      .single();
    if (!data) return null;
    if (data.processed_at) {
      // Ya estaba guardada; si sigue en el feed es que el ack no llegó. Se repite el ack.
      if (!data.error?.startsWith("Ignorado"))
        await deps.port.ackBookingRevision(revision.id);
      return { status: "acked_again" };
    }
    id = data.id;
  } else id = saved.id;
  return processStoredChannexEvent(db, id, deps);
}

export type PullSummary = {
  revisions: number;
  processed: number;
  failed: number;
};

/** Lectura de respaldo: trae las revisiones sin confirmar y las procesa, de la más vieja a la más nueva. */
export async function pullBookingFeed(
  db: Db,
  deps: ProcessDeps,
  /** Solo las revisiones de esta propiedad de Channex (botón "sincronizar ahora"). */
  externalPropertyId?: string,
): Promise<PullSummary> {
  const started = Date.now();
  const revisions = await deps.port.bookingRevisionsFeed(externalPropertyId);
  const summary: PullSummary = {
    revisions: revisions.length,
    processed: 0,
    failed: 0,
  };
  const perProperty = new Map<string, number>();
  for (const rev of revisions) {
    perProperty.set(
      rev.attributes.property_id,
      (perProperty.get(rev.attributes.property_id) ?? 0) + 1,
    );
    try {
      await ingestFeedRevision(db, rev, deps);
      summary.processed++;
    } catch {
      summary.failed++;
    }
  }
  // Registro por conexión activa: última lectura y cuántas revisiones trajo.
  let connQuery = db
    .from("channel_connections")
    .select("id, org_id, property_id, external_property_id")
    .eq("provider", "channex")
    .eq("status", "active");
  if (externalPropertyId) connQuery = connQuery.eq("external_property_id", externalPropertyId);
  const { data: conns } = await connQuery;
  const now = new Date().toISOString();
  for (const c of conns ?? []) {
    if (!c.external_property_id) continue;
    const items = perProperty.get(c.external_property_id) ?? 0;
    await db
      .from("channel_connections")
      .update({ last_pull_at: now })
      .eq("id", c.id);
    if (items > 0 || summary.failed > 0)
      await db.from("ari_sync_log").insert({
        org_id: c.org_id,
        property_id: c.property_id,
        connection_id: c.id,
        kind: "booking_pull",
        items,
        status: summary.failed > 0 ? "partial" : "ok",
        duration_ms: Date.now() - started,
        response: { revisions: items, failed: summary.failed } as Json,
      });
  }
  return summary;
}
