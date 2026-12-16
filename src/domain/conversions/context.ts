// Junta lo que una plataforma necesita para reconocer a la persona: IDs de clic, navegador, y email
// y teléfono cifrados con SHA-256. Nada sale de acá sin cifrar.
// Si la persona pidió una baja, no viajan ni email ni teléfono: solo el ID del clic.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { hashForPlatform, hashIdentity } from "@/domain/identity/normalize";
import type { Database } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import type { ConversionPayload } from "./enqueue";

type Db = SupabaseClient<Database>;

const CLICK_KEYS = [
  "fbclid",
  "fbc",
  "fbp",
  "gclid",
  "gbraid",
  "wbraid",
  "ttclid",
  "ttp",
  "ga",
  "ga_session",
] as const;
export type ClickData = Partial<
  Record<(typeof CLICK_KEYS)[number] | "ctwa_clid", string>
>;

export type ConversionContext = {
  clicks: ClickData;
  /** Cada plataforma pide su propio formato antes de cifrar. */
  hashed: {
    meta: { em: string[]; ph: string[] };
    google: { em: string[]; ph: string[] };
    tiktok: { em: string[]; ph: string[] };
  };
  /** Id interno de la ficha, cifrado. */
  externalId: string | null;
  countryHash: string | null;
  ip: string | null;
  userAgent: string | null;
  pageUrl: string | null;
  /** Empezó en la web de reservas (y no en una charla). */
  fromWeb: boolean;
  item: { id: string; name: string } | null;
  optedOut: boolean;
};

const Attribution = z
  .object({
    click_ids: z.record(z.string(), z.unknown()).catch({}),
    page_url: z.string().nullish().catch(null),
    user_agent: z.string().nullish().catch(null),
    ip: z.string().nullish().catch(null),
  })
  .partial()
  .catch({});
const Items = z
  .object({ unit_type_id: z.string(), unit_type: z.string().nullish() })
  .nullish()
  .catch(null);

const DAY = 86_400_000;
/** Los IDs de clic sirven como mucho 90 días. */
export const CLICK_DAYS = 90;

/** Completa lo que falta en `into` con los IDs de `from` (lo más nuevo se lee primero). */
export function mergeClicks(into: ClickData, from: unknown): ClickData {
  if (!from || typeof from !== "object") return into;
  for (const k of CLICK_KEYS) {
    const v = (from as Record<string, unknown>)[k];
    if (!into[k] && typeof v === "string" && v) into[k] = v;
  }
  return into;
}

export async function loadConversionContext(
  raw: Db,
  orgId: string,
  p: ConversionPayload,
): Promise<ConversionContext> {
  const db = strictReads(raw);
  const at = Date.parse(p.event_time);
  const since = new Date(at - CLICK_DAYS * DAY).toISOString();
  const [quote, guest, visits, identities, suppressed, conversation] =
    await Promise.all([
      p.quote_id
        ? db
            .from("quotes")
            .select("attribution, items, created_by_type")
            .eq("id", p.quote_id)
            .eq("org_id", orgId)
            .maybeSingle()
        : null,
      p.guest_id
        ? db
            .from("guests")
            .select("email, phone_e164, country")
            .eq("id", p.guest_id)
            .eq("org_id", orgId)
            .maybeSingle()
        : null,
      p.guest_id
        ? db
            .from("events")
            .select("click_ids")
            .eq("org_id", orgId)
            .eq("guest_id", p.guest_id)
            .neq("click_ids", "{}")
            .gte("occurred_at", since)
            .lte("occurred_at", new Date(at + 60_000).toISOString())
            .order("occurred_at", { ascending: false })
            .limit(20)
        : null,
      p.guest_id
        ? db
            .from("guest_identities")
            .select("kind, value")
            .eq("org_id", orgId)
            .eq("guest_id", p.guest_id)
            .in("kind", [
              "fbclid",
              "gclid",
              "ttclid",
              "fbp",
              "fbc",
              "ga_client_id",
            ])
            .gte("last_seen_at", since)
            .order("last_seen_at", { ascending: false })
            .limit(50)
        : null,
      p.guest_id
        ? db
            .from("suppressions")
            .select("id")
            .eq("org_id", orgId)
            .eq("guest_id", p.guest_id)
            .neq("reason", "bounce")
            .limit(1)
        : null,
      p.conversation_id
        ? db
            .from("conversations")
            .select("referral")
            .eq("id", p.conversation_id)
            .eq("org_id", orgId)
            .maybeSingle()
        : null,
    ]);

  const a = Attribution.parse(quote?.data?.attribution ?? {});
  const clicks: ClickData = {};
  mergeClicks(clicks, a.click_ids);
  for (const v of visits?.data ?? []) mergeClicks(clicks, v.click_ids);
  for (const i of identities?.data ?? [])
    mergeClicks(clicks, {
      [i.kind === "ga_client_id" ? "ga" : i.kind]: i.value,
    });
  const ctwa = (conversation?.data?.referral as { ctwa_clid?: unknown } | null)
    ?.ctwa_clid;
  if (typeof ctwa === "string" && ctwa) clicks.ctwa_clid = ctwa;

  const optedOut = Boolean(suppressed?.data?.length);
  const email = optedOut ? null : (guest?.data?.email ?? null);
  const phone = optedOut ? null : (guest?.data?.phone_e164 ?? null);
  const hashes = (platform: "meta" | "google" | "tiktok") => ({
    em: email ? hashForPlatform(platform, "email", email) : [],
    ph: phone ? hashForPlatform(platform, "phone", phone) : [],
  });
  const country = guest?.data?.country?.trim().toLowerCase() ?? "";
  const item = Items.parse(quote?.data?.items);
  return {
    clicks,
    hashed: {
      meta: hashes("meta"),
      google: hashes("google"),
      tiktok: hashes("tiktok"),
    },
    externalId:
      p.guest_id && !optedOut ? hashIdentity("external_id", p.guest_id) : null,
    countryHash:
      !optedOut && /^[a-z]{2}$/.test(country)
        ? hashIdentity("country", country)
        : null,
    ip: a.ip ?? null,
    userAgent: a.user_agent ?? null,
    pageUrl: a.page_url ?? null,
    fromWeb: quote?.data?.created_by_type === "web",
    item: item
      ? { id: item.unit_type_id, name: item.unit_type ?? "Alojamiento" }
      : null,
    optedOut,
  };
}
