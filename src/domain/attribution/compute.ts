// Recorre las consultas y reservas directas recientes de un alojamiento y guarda en `attributions`
// de qué anuncio vino cada una. Se puede correr las veces que haga falta: hay una sola por consulta
// y solo se escribe lo que cambió.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClickIds, Utm } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";
import { errorText, fetchAllPages } from "@/lib/supabase/pages";
import { strictReads } from "@/lib/supabase/strict-reads";
import {
  CLICK_DAYS,
  decideOrigin,
  nameKey,
  type AdIndex,
  type AdRef,
  type LeadFacts,
  type Visit,
} from "./decide";

type Db = SupabaseClient<Database>;
type Insert = Database["public"]["Tables"]["attributions"]["Insert"];

const DAY = 86_400_000;
/** Consultas que se vuelven a mirar: el origen puede aparecer después (por ejemplo, al unir fichas). */
const LOOKBACK_DAYS = 100;

async function all<T>(
  page: Parameters<typeof fetchAllPages<T>>[0],
): Promise<T[]> {
  const { data, error } = await fetchAllPages(page);
  if (error) throw new Error(`atribución: ${errorText(error)}`);
  return data;
}

/** Anuncios, conjuntos y campañas de las cuentas del alojamiento, por id y por nombre. */
export async function loadAdIndex(
  db: Db,
  propertyId: string,
): Promise<AdIndex> {
  const campaigns = await all((a, b) =>
    db
      .from("ad_campaigns")
      .select(
        "external_id, name, platform, ad_accounts!inner(property_id), ad_sets(external_id, name, ads(external_id, name))",
      )
      .eq("ad_accounts.property_id", propertyId)
      .order("id")
      .range(a, b),
  );
  const byId = new Map<string, AdRef>();
  const byName = new Map<string, AdRef | null>();
  const add = (id: string, name: string, ref: AdRef) => {
    byId.set(id, ref);
    const key = nameKey(name);
    byName.set(key, byName.has(key) ? null : ref);
  };
  for (const c of campaigns) {
    const base = { platform: c.platform, campaignId: c.external_id };
    add(c.external_id, c.name, { ...base, adsetId: null, adId: null });
    for (const s of c.ad_sets) {
      add(s.external_id, s.name, {
        ...base,
        adsetId: s.external_id,
        adId: null,
      });
      for (const ad of s.ads)
        add(ad.external_id, ad.name, {
          ...base,
          adsetId: s.external_id,
          adId: ad.external_id,
        });
    }
  }
  return { byId, byName };
}

export type AttributionTotals = {
  looked: number;
  created: number;
  updated: number;
};

export async function computeAttribution(
  raw: Db,
  p: { orgId: string; propertyId: string; now?: Date },
): Promise<AttributionTotals> {
  const db = strictReads(raw);
  const now = p.now ?? new Date();
  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY).toISOString();
  const visitsSince = new Date(
    now.getTime() - (LOOKBACK_DAYS + CLICK_DAYS) * DAY,
  ).toISOString();
  const [index, opportunities, reservations, events, existing] =
    await Promise.all([
      loadAdIndex(db, p.propertyId),
      all((a, b) =>
        db
          .from("opportunities")
          .select("id, guest_id, created_at, conversations(referral)")
          .eq("property_id", p.propertyId)
          .gte("created_at", since)
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("reservations")
          .select("id, guest_id, created_at")
          .eq("property_id", p.propertyId)
          .is("opportunity_id", null)
          .in("channel", [
            "direct_whatsapp",
            "direct_web",
            "direct_phone",
            "direct_instagram",
            "direct_email",
          ])
          .gte("created_at", since)
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("events")
          .select("guest_id, occurred_at, utm, click_ids")
          .eq("org_id", p.orgId)
          .eq("property_id", p.propertyId)
          .not("guest_id", "is", null)
          .gte("occurred_at", visitsSince)
          .or("utm.neq.{},click_ids.neq.{}")
          .order("id")
          .range(a, b),
      ),
      all((a, b) =>
        db
          .from("attributions")
          .select(
            "id, opportunity_id, reservation_id, model, ad_platform, campaign_id, adset_id, ad_id, confidence",
          )
          .eq("property_id", p.propertyId)
          .order("id")
          .range(a, b),
      ),
    ]);

  const visits = new Map<string, Visit[]>();
  for (const e of events) {
    const list = visits.get(e.guest_id!) ?? [];
    list.push({
      at: e.occurred_at,
      utm: (e.utm ?? {}) as Utm,
      clickIds: (e.click_ids ?? {}) as ClickIds,
    });
    visits.set(e.guest_id!, list);
  }
  const known = new Map(
    existing.map((x) => [x.opportunity_id ?? x.reservation_id!, x]),
  );
  const units = [
    ...opportunities.map((o) => ({
      key: { opportunity_id: o.id },
      id: o.id,
      guestId: o.guest_id,
      at: o.created_at,
      referral: (o.conversations?.referral ?? null) as LeadFacts["referral"],
    })),
    ...reservations.map((r) => ({
      key: { reservation_id: r.id },
      id: r.id,
      guestId: r.guest_id,
      at: r.created_at,
      referral: null,
    })),
  ];

  const inserts: Insert[] = [];
  let updated = 0;
  for (const u of units) {
    const o = decideOrigin(
      {
        at: u.at,
        referral: u.referral,
        visits: (u.guestId && visits.get(u.guestId)) || [],
      },
      index,
    );
    if (!o) continue;
    const row = {
      model: o.model,
      ad_platform: o.platform,
      campaign_id: o.campaignId,
      adset_id: o.adsetId,
      ad_id: o.adId,
      confidence: o.confidence,
    };
    const before = known.get(u.id);
    if (!before) {
      inserts.push({
        org_id: p.orgId,
        property_id: p.propertyId,
        ...u.key,
        ...row,
        utm: o.utm,
      });
      continue;
    }
    // Si un anuncio se borró de la plataforma, no se pierde la campaña que ya se conocía.
    const next = {
      ...row,
      campaign_id:
        row.campaign_id ??
        (before.ad_id === row.ad_id ? before.campaign_id : null),
      adset_id:
        row.adset_id ?? (before.ad_id === row.ad_id ? before.adset_id : null),
    };
    if (
      (Object.keys(next) as (keyof typeof next)[]).every(
        (k) => before[k] === next[k],
      )
    )
      continue;
    const { error } = await db
      .from("attributions")
      .update({ ...next, utm: o.utm })
      .eq("id", before.id);
    if (error) throw new Error(`atribución: ${error.message}`);
    updated++;
  }

  let created = 0;
  for (let i = 0; i < inserts.length; i += 200) {
    const chunk = inserts.slice(i, i + 200);
    const { error } = await db.from("attributions").insert(chunk);
    if (!error) {
      created += chunk.length;
      continue;
    }
    if (error.code !== "23505") throw new Error(`atribución: ${error.message}`);
    // Otra corrida guardó alguna al mismo tiempo: van de a una y la repetida se saltea.
    for (const row of chunk) {
      const { error: e } = await db.from("attributions").insert(row);
      if (!e) created++;
      else if (e.code !== "23505") throw new Error(`atribución: ${e.message}`);
    }
  }
  return { looked: units.length, created, updated };
}

export const SELF_REPORTED = [
  "Instagram",
  "Facebook",
  "Google",
  "TikTok",
  "Me lo recomendaron",
  "Ya vinimos antes",
  "Otro",
] as const;

/**
 * Lo que contó el huésped. Solo si no hay una prueba mejor. Es PROXY y no se le asigna a ningún
 * anuncio: que diga "Instagram" no dice cuál vio, ni si era pauta.
 */
export async function saveSelfReported(
  raw: Db,
  p: {
    orgId: string;
    propertyId: string;
    reservationId: string;
    opportunityId: string | null;
    answer: (typeof SELF_REPORTED)[number];
  },
): Promise<"saved" | "better"> {
  const db = strictReads(raw);
  const q = db.from("attributions").select("id, model");
  const { data } = await (
    p.opportunityId
      ? q.eq("opportunity_id", p.opportunityId)
      : q.eq("reservation_id", p.reservationId).is("opportunity_id", null)
  ).maybeSingle();
  if (data && data.model !== "self_reported") return "better";
  const utm = { respuesta: p.answer };
  const { error } = data
    ? await db.from("attributions").update({ utm }).eq("id", data.id)
    : await db.from("attributions").insert({
        org_id: p.orgId,
        property_id: p.propertyId,
        reservation_id: p.reservationId,
        opportunity_id: p.opportunityId,
        model: "self_reported",
        confidence: "proxy",
        utm,
      });
  if (error) throw new Error(`atribución: ${error.message}`);
  return "saved";
}
