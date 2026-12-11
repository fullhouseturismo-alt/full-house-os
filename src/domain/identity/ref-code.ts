// Código de referencia de WhatsApp (ref:XXXX): une la visita anónima a la web con el
// huésped que después escribe por WhatsApp. El webhook del día 4 llama a linkRefCode con el
// texto del primer mensaje.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { attachAnonymousEvents, type ClickIds } from "@/domain/events/track";
import { addIdentities } from "./resolve";

type Db = SupabaseClient<Database>;

const REF_PATTERN = /\bref:([A-Z0-9]{4,8})\b/i;

/** Saca el código del texto del mensaje, o null. */
export function extractRefCode(text: string | null | undefined): string | null {
  const m = text?.match(REF_PATTERN);
  return m ? m[1]!.toUpperCase() : null;
}

/** Quita el código del texto para mostrarlo limpio en la bandeja y al vendedor. */
export function stripRefCode(text: string): string {
  return text
    .replace(REF_PATTERN, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function asClickIds(value: unknown): ClickIds {
  if (!value || typeof value !== "object") return {};
  const out: ClickIds = {};
  for (const k of ["fbclid", "gclid", "ttclid", "fbp", "fbc", "ga"] as const) {
    const v = (value as Record<string, unknown>)[k];
    if (typeof v === "string" && v) out[k] = v;
  }
  return out;
}

export type RefLink = {
  code: string;
  anonymousId: string;
  clickIds: ClickIds;
  utm: Record<string, string>;
} | null;

/**
 * Si el texto trae un código conocido: une la visita con el huésped (identidad anonymous_id
 * y los IDs de clic), le pasa los eventos de la web y marca el código como usado.
 */
export async function linkRefCode(
  db: Db,
  orgId: string,
  text: string,
  guestId: string,
): Promise<RefLink> {
  const code = extractRefCode(text);
  if (!code) return null;
  const { data: ref } = await db
    .from("tracking_refs")
    .select("id, anonymous_id, click_ids, utm, guest_id")
    .eq("org_id", orgId)
    .eq("code", code)
    .maybeSingle();
  if (!ref) return null;

  const clickIds = asClickIds(ref.click_ids);
  await addIdentities(db, orgId, guestId, {
    anonymous_id: ref.anonymous_id,
    fbclid: clickIds.fbclid,
    gclid: clickIds.gclid,
    ttclid: clickIds.ttclid,
    fbp: clickIds.fbp,
    fbc: clickIds.fbc,
    ga_client_id: clickIds.ga,
  });
  await attachAnonymousEvents(db, orgId, ref.anonymous_id, guestId);
  if (!ref.guest_id) {
    await db
      .from("tracking_refs")
      .update({ guest_id: guestId, claimed_at: new Date().toISOString() })
      .eq("id", ref.id);
  }
  const utm =
    ref.utm && typeof ref.utm === "object" && !Array.isArray(ref.utm)
      ? (ref.utm as Record<string, string>)
      : {};
  return { code, anonymousId: ref.anonymous_id, clickIds, utm };
}
