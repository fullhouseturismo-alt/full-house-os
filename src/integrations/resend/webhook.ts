// Avisos de Resend sobre cada email de campaña: entregado, abierto, rebotado o marcado como spam. El
// envío se busca por el id de Resend y, si el aviso llegó antes de guardarlo, por la etiqueta send_id.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { blockAfterReport, SEND_COLS } from "@/domain/email/unsubscribe";
import { track, type EventName } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { pauseIfUnhealthy } from "../email-campaigns";

type Db = SupabaseClient<Database>;
export const PROVIDER = "resend";

const Payload = z.object({
  type: z.string(),
  created_at: z.string(),
  data: z.object({
    email_id: z.string().optional(),
    tags: z.record(z.string(), z.string()).optional().catch(undefined),
    bounce: z.object({ type: z.string().optional() }).optional(),
  }),
});

type Kind = "delivered" | "opened" | "bounced" | "complained";
const KINDS: Record<string, Kind> = {
  "email.delivered": "delivered",
  "email.opened": "opened",
  "email.bounced": "bounced",
  "email.suppressed": "bounced",
  "email.complained": "complained",
};
const EVENT: Partial<Record<Kind, EventName>> = {
  opened: "email_opened",
  bounced: "email_bounced",
};

/** Procesa un aviso guardado. Repetirlo no cambia nada. Devuelve null si ya estaba hecho. */
export async function processStoredResendEvent(
  db: Db,
  eventId: string,
): Promise<string | null> {
  const { data: ev, error } = await db
    .from("webhook_events")
    .select("id, external_id, payload, processed_at")
    .eq("id", eventId)
    .eq("provider", PROVIDER)
    .maybeSingle();
  if (error) throw new Error(`webhook_events: ${error.message}`);
  if (!ev || ev.processed_at) return null;
  const done = async (note: string | null) => {
    const r = await db
      .from("webhook_events")
      .update({ processed_at: new Date().toISOString(), error: note })
      .eq("id", ev.id);
    if (r.error) throw new Error(`webhook_events: ${r.error.message}`);
    return note ?? "ok";
  };
  try {
    const p = Payload.safeParse(ev.payload);
    const kind = p.success ? KINDS[p.data.type] : undefined;
    if (!p.success || !kind) return await done("Ignorado: aviso sin uso");
    const { email_id, tags, bounce } = p.data.data;
    const find = async (col: "provider_id" | "id", value: string) => {
      const r = await db
        .from("email_sends")
        .select(SEND_COLS)
        .eq(col, value)
        .maybeSingle();
      if (r.error) throw new Error(`email_sends: ${r.error.message}`);
      return r.data;
    };
    const tagged = z.uuid().safeParse(tags?.send_id);
    const send =
      (email_id ? await find("provider_id", email_id) : null) ??
      (tagged.success ? await find("id", tagged.data) : null);
    if (!send) return await done("Ignorado: no es de una campaña");
    // Un rebote pasajero (casilla llena) no bloquea a nadie: Resend reintenta solo.
    if (
      p.data.type === "email.bounced" &&
      bounce?.type &&
      bounce.type !== "Permanent"
    )
      return await done("Ignorado: rebote pasajero");

    const at = p.data.created_at;
    const { error: e1 } = await db.from("email_events").upsert(
      {
        org_id: send.org_id,
        campaign_id: send.campaign_id,
        guest_id: send.guest_id,
        send_id: send.id,
        message_id: email_id ?? null,
        kind,
        external_id: `resend:${ev.external_id}`,
        at,
      },
      { onConflict: "external_id", ignoreDuplicates: true },
    );
    if (e1) throw new Error(`email_events: ${e1.message}`);
    const col = `${kind}_at` as const;
    const patch: Database["public"]["Tables"]["email_sends"]["Update"] = {};
    patch[col] = at;
    const { error: e2 } = await db
      .from("email_sends")
      .update(patch)
      .eq("id", send.id)
      .is(col, null);
    if (e2) throw new Error(`email_sends: ${e2.message}`);

    const name = EVENT[kind];
    if (name)
      await track(db, {
        orgId: send.org_id,
        propertyId: send.property_id,
        guestId: send.guest_id,
        name,
        dedupKey: `${name}:${send.id}`,
        occurredAt: at,
        source: "provider",
        channel: "email",
        campaignId: send.campaign_id,
        // Gmail y Apple abren solos muchos emails: la apertura es aproximada.
        confidence: kind === "opened" ? "proxy" : "verified",
        properties: { send_id: send.id },
      });
    if (kind === "bounced" || kind === "complained") {
      await blockAfterReport(
        db,
        send,
        kind === "bounced" ? "bounce" : "complaint",
      );
      await pauseIfUnhealthy(db, send.campaign_id);
    }
    return await done(null);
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
