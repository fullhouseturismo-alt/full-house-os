// Lo que ve el hotel de su web de reservas: textos que hay que traducir, reservas empezadas con su
// origen y su recordatorio, y los números de los últimos 30 días.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { adPlatformFor } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { extrasTotal } from "./confirm";
import { loadUnitTypes, loadWebOffers } from "./search";
import type { BookingEngineSettings } from "./settings";

type Db = SupabaseClient<Database>;

/** Todos los textos del hotel que aparecen en la web, sin repetir. */
export async function webTexts(
  db: Db,
  propertyId: string,
  currency: string,
  engine: BookingEngineSettings,
): Promise<string[]> {
  const [types, offers, plans] = await Promise.all([
    loadUnitTypes(db, propertyId),
    loadWebOffers(db, propertyId, currency),
    db
      .from("rate_plans")
      .select("name, includes, cancellation_policy")
      .eq("property_id", propertyId)
      .eq("active", true),
  ]);
  const all = [
    engine.tagline,
    engine.benefit,
    ...types.flatMap((t) => [t.name, t.description, ...t.amenities]),
    ...offers.flatMap((o) => [o.name, o.description]),
    ...(plans.data ?? []).flatMap((p) => [
      p.name,
      p.includes,
      z.object({ texto: z.string() }).safeParse(p.cancellation_policy).data
        ?.texto,
    ]),
  ];
  return [
    ...new Set(all.map((t) => t?.trim() ?? "").filter((t) => t.length > 0)),
  ];
}

const Attribution = z
  .object({
    utm: z.record(z.string(), z.string()).catch({}),
    click_ids: z.record(z.string(), z.string()).catch({}),
  })
  .catch({ utm: {}, click_ids: {} });

const PLATFORM = { meta: "Meta", google: "Google", tiktok: "TikTok" };

/** "Meta, campaña Verano, anuncio Pileta", "instagram" o "Directo". */
export function originLabel(attribution: unknown): string {
  const { utm, click_ids } = Attribution.parse(attribution);
  const platform = adPlatformFor(click_ids, utm);
  const parts = [
    platform ? PLATFORM[platform] : utm.utm_source,
    utm.utm_campaign && `campaña ${utm.utm_campaign}`,
    utm.utm_content && `anuncio ${utm.utm_content}`,
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "Directo, sin anuncio";
}

const Items = z.looseObject({
  unit_type: z.string().catch(""),
  check_in: z.string(),
  check_out: z.string(),
});

/** Por qué no salió un recordatorio, en criollo. */
export const REMINDER_REASON: Record<string, string> = {
  already_reminded: "ya había recibido uno en la última semana",
  no_longer_available: "la fecha ya se ocupó",
  suppressed: "pidió no recibir emails",
  outside_window: "no quedaba un horario permitido antes de que venza",
  guest_staying: "está alojado ahora",
  no_channel: "no dejó un email válido",
  paid: "ya reservó",
  replaced: "empezó otra reserva y vale el recordatorio de esa",
  opted_out: "pidió no recibir emails",
  quote_expired: "la reserva venció",
};

export async function listWebBookings(db: Db, propertyId: string) {
  const { data, error } = await db
    .from("quotes")
    .select(
      "id, created_at, status, valid_until, total_cents, deposit_cents, currency, items, language, extras, attribution, guests(id, display_name, first_name, last_name), reservations(id, status), inventory_blocks(expires_at), quote_followups(id, step, status, due_at, sent_at, channel, cancel_reason, skip_reason, body)",
    )
    .eq("property_id", propertyId)
    .eq("created_by_type", "web")
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(`reservas web: ${error.message}`);
  return data.flatMap((q) => {
    const items = Items.safeParse(q.items);
    if (!items.success) return [];
    const g = q.guests;
    return [
      {
        id: q.id,
        createdAt: q.created_at,
        paid: q.status === "paid",
        expired:
          q.status === "expired" ||
          (q.status === "sent" &&
            !!q.valid_until &&
            new Date(q.valid_until) <= new Date()),
        reservationId:
          q.reservations.find((r) => r.status !== "cancelled")?.id ?? null,
        /** Está pagando ahora: hasta cuándo tiene la fecha guardada. */
        holdUntil:
          q.inventory_blocks.find(
            (x) => x.expires_at && new Date(x.expires_at) > new Date(),
          )?.expires_at ?? null,
        totalCents: Number(q.total_cents),
        extrasCents: extrasTotal(q.extras),
        depositCents: Number(q.deposit_cents),
        currency: q.currency === "USD" ? ("USD" as const) : ("ARS" as const),
        unitType: items.data.unit_type,
        checkIn: items.data.check_in,
        checkOut: items.data.check_out,
        origin: originLabel(q.attribution),
        guestId: g?.id ?? null,
        guest:
          [g?.first_name, g?.last_name].filter(Boolean).join(" ") ||
          g?.display_name ||
          "Sin nombre",
        reminder: q.quote_followups.find((f) => f.step === "web_2h") ?? null,
      },
    ];
  });
}

/** Últimos 30 días: visitas al motor, reservas empezadas y reservas con seña. */
export async function webStats(db: Db, propertyId: string, now = new Date()) {
  const since = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  const quotes = () =>
    db
      .from("quotes")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propertyId)
      .eq("created_by_type", "web")
      .gte("created_at", since);
  const [views, started, paid] = await Promise.all([
    db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("property_id", propertyId)
      .eq("name", "booking_engine_view")
      .gte("occurred_at", since),
    quotes(),
    quotes().eq("status", "paid"),
  ]);
  return {
    views: views.count ?? 0,
    started: started.count ?? 0,
    paid: paid.count ?? 0,
  };
}
