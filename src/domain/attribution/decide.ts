// De qué anuncio vino una consulta (docs/METRICAS.md, "Atribución"). Lógica pura.
// Prioridad: clic a WhatsApp, último clic pago en la web, UTM de pauta y, al final, lo que contó la
// persona (eso lo carga el hotel en la reserva). Si no hay evidencia, no se inventa: devuelve null.
import { adPlatformFor, type ClickIds, type Utm } from "@/domain/events/track";
import type { Database } from "@/lib/supabase/database.types";

export type AdPlatform = Database["public"]["Enums"]["ad_platform"];
type Confidence = Database["public"]["Enums"]["confidence"];

export type AdRef = {
  platform: AdPlatform;
  campaignId: string;
  adsetId: string | null;
  adId: string | null;
};
export type AdIndex = {
  /** Por id de la plataforma. */
  byId: ReadonlyMap<string, AdRef>;
  /** Por nombre normalizado; null si el nombre se repite y no alcanza para saber cuál es. */
  byName: ReadonlyMap<string, AdRef | null>;
};

export type Visit = { at: string; utm: Utm; clickIds: ClickIds };
export type LeadFacts = {
  /** Cuándo llegó la consulta. */
  at: string;
  referral: {
    source_id?: string | null;
    source_type?: string | null;
    ctwa_clid?: string | null;
  } | null;
  visits: readonly Visit[];
};

export type Origin = {
  model: "ctwa" | "last_paid_click";
  platform: AdPlatform;
  campaignId: string | null;
  adsetId: string | null;
  adId: string | null;
  utm: Utm;
  confidence: Confidence;
};

export const CLICK_DAYS = 90;
const DAY = 86_400_000;
/** La visita y la consulta se guardan casi juntas: se acepta un margen. */
const SLACK = 10 * 60_000;

export const nameKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Busca el anuncio en los UTM: primero por id, después por nombre, del más fino al más general. */
export function adFromUtm(
  utm: Utm,
  index: AdIndex,
  platform: AdPlatform | null,
): AdRef | null {
  const values = [utm.utm_content, utm.utm_term, utm.utm_campaign].flatMap(
    (v) => (v?.trim() ? [v.trim()] : []),
  );
  const fits = (r: AdRef | null | undefined) =>
    r && (!platform || r.platform === platform) ? r : null;
  for (const v of values) {
    const hit = fits(index.byId.get(v));
    if (hit) return hit;
  }
  for (const v of values) {
    const hit = fits(index.byName.get(nameKey(v)));
    if (hit) return hit;
  }
  return null;
}

const PAID = /^(paid|cpc|ppc|cpm|ads?|paid[-_ ]?social|pago|pauta)/i;

export function decideOrigin(f: LeadFacts, index: AdIndex): Origin | null {
  const ref = f.referral;
  // `post` es una publicación sin pauta: no es un anuncio.
  if (ref?.ctwa_clid || (ref?.source_id && ref.source_type === "ad")) {
    const ad = ref.source_id ? index.byId.get(ref.source_id) : undefined;
    return {
      model: "ctwa",
      platform: "meta",
      campaignId: ad?.campaignId ?? null,
      adsetId: ad?.adsetId ?? null,
      adId: ref.source_id ?? null,
      utm: {},
      confidence: ref.ctwa_clid ? "verified" : "proxy",
    };
  }

  const at = Date.parse(f.at);
  const visits = f.visits
    .filter((v) => {
      const t = Date.parse(v.at);
      return t <= at + SLACK && t >= at - CLICK_DAYS * DAY;
    })
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const v of visits) {
    const platform = adPlatformFor(v.clickIds, v.utm);
    const ad = adFromUtm(v.utm, index, platform);
    const from = ad?.platform ?? platform;
    if (!from) continue;
    const c = v.clickIds;
    // gclid y ttclid salen solo de anuncios. fbclid lo agrega Meta a cualquier link, también sin
    // pauta: prueba el anuncio solo si además el UTM dice cuál es.
    const paidClick = Boolean(c.gclid || c.gbraid || c.wbraid || c.ttclid);
    const paidUtm = Boolean(ad) || PAID.test(v.utm.utm_medium ?? "");
    if (!paidClick && !paidUtm) continue;
    return {
      model: "last_paid_click",
      platform: from,
      campaignId: ad?.campaignId ?? null,
      adsetId: ad?.adsetId ?? null,
      adId: ad?.adId ?? null,
      utm: v.utm,
      confidence: paidClick || (c.fbclid && ad) ? "verified" : "proxy",
    };
  }
  return null;
}
