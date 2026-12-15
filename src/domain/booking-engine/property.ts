// Lee el alojamiento de la web de reservas por su dirección corta o por su dominio propio. Solo
// devuelve los que el hotel publicó.
import type { SupabaseClient } from "@supabase/supabase-js";
import { toLocalDateString } from "@/lib/dates";
import type { Currency } from "@/lib/money";
import type { Database } from "@/lib/supabase/database.types";
import { bookingEngineSettings, HOSTNAME, type BookingEngineSettings } from "./settings";

type Db = SupabaseClient<Database>;

export type WebProperty = {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  city: string | null;
  province: string | null;
  country: string;
  currency: Currency;
  timezone: string;
  today: string;
  isDemo: boolean;
  engine: BookingEngineSettings;
};

const COLS = "id, org_id, name, slug, city, province, country, currency, timezone, is_demo, settings";

type Row = Pick<
  Database["public"]["Tables"]["properties"]["Row"],
  "id" | "org_id" | "name" | "slug" | "city" | "province" | "country" | "currency" | "timezone" | "is_demo" | "settings"
>;

export function toWebProperty(p: Row, now = new Date()): WebProperty {
  return {
    id: p.id,
    orgId: p.org_id,
    name: p.name,
    slug: p.slug,
    city: p.city,
    province: p.province,
    country: p.country,
    currency: p.currency === "USD" ? "USD" : "ARS",
    timezone: p.timezone,
    today: toLocalDateString(now, p.timezone),
    isDemo: p.is_demo,
    engine: bookingEngineSettings(p.settings),
  };
}

export async function loadWebProperty(db: Db, slug: string): Promise<WebProperty | null> {
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) return null;
  const { data, error } = await db.from("properties").select(COLS).eq("slug", slug).maybeSingle();
  if (error) throw new Error(`web de reservas: ${error.message}`);
  const p = data && toWebProperty(data);
  return p?.engine.enabled ? p : null;
}

/** Dirección corta del alojamiento que publicó su web de reservas en ese dominio. */
export async function slugForDomain(db: Db, host: string): Promise<string | null> {
  if (!HOSTNAME.test(host)) return null;
  const { data } = await db
    .from("properties")
    .select(COLS)
    .eq("settings->booking_engine->>domain", host)
    .limit(1)
    .maybeSingle();
  return data && bookingEngineSettings(data.settings).enabled ? data.slug : null;
}
