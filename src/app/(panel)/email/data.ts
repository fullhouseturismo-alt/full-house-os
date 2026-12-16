// Lecturas de las pantallas de Email.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { DraftFacts } from "@/ai/email/draft";
import type { Confidence } from "@/components/metrics/confidence-badge";
import { REJECT_REASON_TEXT } from "@/domain/contact";
import { blocksFrom } from "@/domain/email/content";
import { emailBrand } from "@/domain/email/settings";
import { describeRules, rulesFrom, type Rule } from "@/domain/email/segments";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import { botSettingsFrom } from "@/domain/sales/bot-settings";
import { EMAIL_PROPERTY_COLS } from "@/integrations/email-campaigns";
import type { Database, Json } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

export const EMAIL_TABS = [
  { href: "/email", label: "Campañas" },
  { href: "/email/segmentos", label: "Segmentos" },
  { href: "/email/plantillas", label: "Plantillas" },
  { href: "/email/ajustes", label: "Ajustes" },
];

export const CAMPAIGN_STATUS: Record<string, string> = {
  draft: "Borrador",
  approval: "Para aprobar",
  scheduled: "Programada",
  sending: "Saliendo",
  paused: "En pausa",
  sent: "Enviada",
  cancelled: "Cancelada",
};

export type Stats =
  Database["public"]["Functions"]["email_campaign_stats"]["Returns"][number];

/** Números de las campañas, por id. */
export async function loadStats(
  db: Db,
  propertyId: string,
): Promise<Map<string, Stats>> {
  const { data } = await db.rpc("email_campaign_stats", {
    p_property_id: propertyId,
  });
  return new Map((data ?? []).map((s) => [s.campaign_id, s]));
}

/** La etiqueta de un número es la más floja de lo que lo compone (docs/METRICAS.md). */
export function bookingsConfidence(s: Stats): Confidence {
  if (s.real_bookings < s.bookings) return "hypothesis";
  return s.verified_bookings < s.bookings ? "proxy" : "verified";
}

export type SegmentSummary = {
  total: number;
  reachable: number;
  no_consent: number;
  suppressed: number;
  no_email: number;
};

/** Cuenta con la clave secreta: el que llama ya revisó que el alojamiento sea suyo. */
export async function segmentSummary(
  service: Db,
  propertyId: string,
  rules: readonly Rule[],
): Promise<SegmentSummary> {
  const { data } = await service.rpc("segment_summary", {
    p_property_id: propertyId,
    p_rules: rules as unknown as NonNullable<Json>,
  });
  return (
    data?.[0] ?? {
      total: 0,
      reachable: 0,
      no_consent: 0,
      suppressed: 0,
      no_email: 0,
    }
  );
}

export async function loadPersonas(db: Db, propertyId: string) {
  const { data } = await db
    .from("personas")
    .select("id, name")
    .eq("property_id", propertyId)
    .order("name");
  return data ?? [];
}

export type SegmentRow = {
  id: string;
  name: string;
  rules: Rule[] | null;
  text: string;
};

export async function loadSegments(
  db: Db,
  propertyId: string,
): Promise<SegmentRow[]> {
  const [{ data }, personas] = await Promise.all([
    db
      .from("segments")
      .select("id, name, definition")
      .eq("property_id", propertyId)
      .order("created_at"),
    loadPersonas(db, propertyId),
  ]);
  const names = new Map(personas.map((p) => [p.id, p.name]));
  return (data ?? []).map((s) => {
    const rules = rulesFrom(s.definition);
    return { id: s.id, name: s.name, rules, text: describeRules(rules, names) };
  });
}

/** Fotos que se pueden usar en un email: las que el hotel cargó en Reservas web. */
export async function loadPhotos(db: Db, propertyId: string) {
  const { data } = await db
    .from("unit_types")
    .select("name, photos")
    .eq("property_id", propertyId)
    .order("sort_order");
  return (data ?? []).flatMap((u) =>
    u.photos.map((path) => ({ path, alt: u.name })),
  );
}

export async function loadEmailProperty(db: Db, propertyId: string) {
  const { data } = await db
    .from("properties")
    .select(EMAIL_PROPERTY_COLS)
    .eq("id", propertyId)
    .single();
  if (!data) throw new Error("No se encontró el alojamiento");
  return { ...data, brand: emailBrand(data) };
}

/** Lo que Claude puede contar del alojamiento. Sin precios. */
export async function draftFacts(
  db: Db,
  propertyId: string,
): Promise<DraftFacts> {
  const [p, units, offers] = await Promise.all([
    loadEmailProperty(db, propertyId),
    db
      .from("unit_types")
      .select("name, description, amenities, photos")
      .eq("property_id", propertyId)
      .order("sort_order")
      .limit(12),
    db
      .from("offers")
      .select("name, description")
      .eq("property_id", propertyId)
      .eq("active", true)
      .order("name")
      .limit(20),
  ]);
  const engine = bookingEngineSettings(p.settings);
  const bot = botSettingsFrom(p.settings);
  const withPhoto = (units.data ?? []).find((u) => u.photos.length > 0);
  return {
    hotel: p.name,
    place: [p.city, p.province].filter(Boolean).join(", "),
    tagline: engine.tagline,
    benefit: engine.benefit,
    units: (units.data ?? []).map((u) => ({
      name: u.name,
      description: u.description ?? "",
      amenities: Array.isArray(u.amenities) ? u.amenities.map(String) : [],
    })),
    extras: (offers.data ?? []).map((o) => ({
      name: o.name,
      description: o.description ?? "",
    })),
    levers: bot.sales_levers.map((l) => l.text),
    housePhrases: bot.tone.house_phrases,
    photo: withPhoto
      ? { path: withPhoto.photos[0]!, alt: withPhoto.name }
      : null,
    hasWhatsapp: Boolean(p.brand.whatsapp),
    hasBookingPage: Boolean(p.brand.bookingPath),
  };
}

export async function loadCampaign(db: Db, propertyId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await db
    .from("email_campaigns")
    .select(
      "id, name, subject, preview_text, content, status, topic, segment_id, scheduled_at, sent_at, audience_size, paused_reason, is_demo",
    )
    .eq("property_id", propertyId)
    .eq("id", id)
    .maybeSingle();
  return data && { ...data, blocks: blocksFrom(data.content) };
}

const SEND_REASON: Record<string, string> = {
  ...REJECT_REASON_TEXT,
  suppressed: "Se dio de baja o su casilla rebota",
  no_email: "Ya no tiene email",
  cancelled: "Se canceló la campaña",
};

export type Recipient = {
  id: string;
  guestId: string;
  name: string;
  state: string;
  detail: string;
  /** Salió (o se simuló): se puede abrir como lo ve el huésped. */
  viewable: boolean;
};

export const RECIPIENTS_PAGE = 50;

export async function loadRecipients(
  db: Db,
  campaignId: string,
  page: number,
): Promise<{ rows: Recipient[]; total: number }> {
  const from = (page - 1) * RECIPIENTS_PAGE;
  const { data, count } = await db
    .from("email_sends")
    .select(
      "id, guest_id, status, reason, opened_at, clicked_at, bounced_at, complained_at, unsubscribed_at, delivered_at, guests(display_name, first_name, last_name, email)",
      { count: "exact" },
    )
    .eq("campaign_id", campaignId)
    .order("sent_at", { ascending: false, nullsFirst: false })
    .order("id")
    .range(from, from + RECIPIENTS_PAGE - 1);
  const rows = (data ?? []).map((s) => {
    const g = s.guests;
    const state = s.unsubscribed_at
      ? "Se dio de baja"
      : s.complained_at
        ? "La marcó como spam"
        : s.bounced_at
          ? "Rebotó"
          : s.clicked_at
            ? "Hizo clic"
            : s.opened_at
              ? "Abrió"
              : {
                  queued: "En espera",
                  sending: "Saliendo",
                  sent: s.delivered_at ? "Entregado" : "Enviado",
                  simulated: "Enviado (simulado)",
                  rejected: "No se le mandó",
                  cancelled: "No se le mandó",
                  failed: "Falló",
                }[s.status];
    return {
      id: s.id,
      guestId: s.guest_id,
      name:
        g?.display_name ||
        [g?.first_name, g?.last_name].filter(Boolean).join(" ") ||
        g?.email ||
        "Sin nombre",
      state: state ?? s.status,
      detail: s.reason ? (SEND_REASON[s.reason] ?? s.reason) : "",
      viewable: s.status === "sent" || s.status === "simulated",
    };
  });
  return { rows, total: count ?? 0 };
}

/** Por qué no se les mandó a algunos, con cuántos son. */
export async function loadRejections(
  db: Db,
  campaignId: string,
): Promise<{ text: string; n: number }[]> {
  const { data } = await db
    .from("email_sends")
    .select("reason")
    .eq("campaign_id", campaignId)
    .in("status", ["rejected", "cancelled"])
    .limit(1000);
  const by = new Map<string, number>();
  for (const r of data ?? [])
    by.set(r.reason ?? "", (by.get(r.reason ?? "") ?? 0) + 1);
  return [...by]
    .map(([reason, n]) => ({ text: SEND_REASON[reason] ?? "Otro motivo", n }))
    .sort((a, b) => b.n - a.n);
}
