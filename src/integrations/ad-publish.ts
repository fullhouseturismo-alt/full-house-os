// Sube un anuncio armado en el panel: archivo, creativo y anuncio, siempre EN PAUSA. Cada paso guarda el
// id que devolvió Meta, así reintentar sigue desde donde quedó y no repite lo hecho. Activarlo es otra
// función, que pide quién lo aprobó. En la demo o con META_ADS_MODE distinto de "live" no sale nada.
import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CREATIVES_BUCKET, waWithCode } from "@/domain/creatives/library";
import type { Database, Json } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import { adsMode, metaAdsClient } from "./ads-ingest";
import { AdsApiError } from "./ads-types";
import type { FetchLike } from "./conversion-http";
import {
  adsetPage,
  createCreative,
  createPausedAd,
  setAdStatus,
  uploadImage,
  uploadVideo,
  videoState,
} from "./meta/publish";

type Db = SupabaseClient<Database>;
type Patch = Database["public"]["Tables"]["ad_publications"]["Update"];

const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
/** Código corto del anuncio, sin letras que se confundan entre sí. */
export const newAdCode = () =>
  Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

/** Pasado este rato, una subida que quedó a medias se puede retomar. */
const STUCK_MS = 10 * 60_000;
const VIDEO_LINK_SECONDS = 6 * 3600;
const GREETING =
  "¡Hola! Contanos las fechas y cuántos son, y te pasamos disponibilidad.";

export type PublishResult = {
  status: "paused" | "processing" | "failed" | "busy";
  simulated: boolean;
  error?: string;
};

async function load(db: Db, id: string) {
  const { data } = await strictReads(db)
    .from("ad_publications")
    .select(
      "*, properties!inner(is_demo), creatives!inner(kind, asset_paths), ad_sets!inner(external_id, ad_campaigns!inner(ad_accounts!inner(platform, external_id, token_secret_id)))",
    )
    .eq("id", id)
    .single();
  return data!;
}

const simulatedFor = (isDemo: boolean) => isDemo || adsMode("meta") === "mock";

async function save(db: Db, id: string, patch: Patch) {
  const { error } = await db.from("ad_publications").update(patch).eq("id", id);
  if (error) throw new Error(`anuncio: ${error.message}`);
}

/** Lo deja en la lista de anuncios del conjunto, para verlo en Pauta y unir sus consultas. */
async function saveAd(
  db: Db,
  p: Awaited<ReturnType<typeof load>>,
  externalId: string,
  status: string,
) {
  const { error } = await db.from("ads").upsert(
    {
      org_id: p.org_id,
      ad_set_id: p.ad_set_id,
      external_id: externalId,
      name: p.ad_name,
      status,
      creative_id: p.creative_id,
    },
    { onConflict: "ad_set_id,external_id" },
  );
  if (error) throw new Error(`anuncio: ${error.message}`);
}

export async function publishPaused(
  db: Db,
  id: string,
  opts: { fetch?: FetchLike; now?: Date } = {},
): Promise<PublishResult> {
  const now = opts.now ?? new Date();
  const p = await load(db, id);
  const simulated = simulatedFor(p.properties.is_demo);
  // Un solo pedido a la vez por anuncio: un doble clic no lo sube dos veces.
  const { data: claimed, error } = await db
    .from("ad_publications")
    .update({ status: "uploading", claimed_at: now.toISOString(), error: null })
    .eq("id", id)
    .or(
      `status.in.(draft,failed,processing),and(status.eq.uploading,claimed_at.lt.${new Date(now.getTime() - STUCK_MS).toISOString()})`,
    )
    .select("id");
  if (error) throw new Error(`anuncio: ${error.message}`);
  if (!claimed.length) return { status: "busy", simulated };

  try {
    let adId = p.external_ad_id;
    if (simulated) adId ??= `sim-${p.id}`;
    else {
      const account = p.ad_sets.ad_campaigns.ad_accounts;
      if (account.platform !== "meta")
        throw new AdsApiError("Por ahora se publica solo en Meta", "request");
      const client = await metaAdsClient(
        db,
        account.token_secret_id,
        opts.fetch,
      );
      if (!client) throw new AdsApiError("Falta el token de Meta", "auth");
      const path = p.creatives.asset_paths[0];
      if (!path)
        throw new AdsApiError("Falta el archivo del anuncio", "request");
      const video = p.creatives.kind === "video";
      const bucket = db.storage.from(CREATIVES_BUCKET);

      if (!p.external_creative_id) {
        const pageId = await adsetPage(client, p.ad_sets.external_id);
        let media = p.external_media_id;
        if (!media) {
          if (video) {
            const link = await bucket.createSignedUrl(path, VIDEO_LINK_SECONDS);
            if (link.error) throw link.error;
            media = await uploadVideo(
              client,
              account.external_id,
              link.data.signedUrl,
              p.ad_name,
            );
          } else {
            const file = await bucket.download(path);
            if (file.error) throw file.error;
            media = await uploadImage(
              client,
              account.external_id,
              new Uint8Array(await file.data.arrayBuffer()),
            );
          }
          await save(db, id, { external_media_id: media });
        }
        let thumbnail: string | null = null;
        if (video) {
          const v = await videoState(client, media);
          if (v.state === "error") {
            await save(db, id, { external_media_id: null });
            throw new AdsApiError("Meta no pudo procesar el video", "request");
          }
          if (v.state === "processing") {
            await save(db, id, { status: "processing" });
            return { status: "processing", simulated };
          }
          thumbnail = v.thumbnail;
        }
        const creative = await createCreative(client, account.external_id, {
          name: p.ad_name,
          pageId,
          headline: p.headline,
          body: p.body,
          waMessage: waWithCode(p.wa_message, p.ad_code),
          greeting: GREETING,
          media: video
            ? { kind: "video", videoId: media, thumbnail: thumbnail! }
            : { kind: "image", hash: media },
        });
        await save(db, id, { external_creative_id: creative });
        p.external_creative_id = creative;
      }
      if (!adId) {
        adId = await createPausedAd(client, account.external_id, {
          name: p.ad_name,
          adsetId: p.ad_sets.external_id,
          creativeId: p.external_creative_id,
        });
        await save(db, id, { external_ad_id: adId });
      }
    }
    // Fuera de la demo, un anuncio simulado no se mezcla con los de verdad.
    if (!simulated || p.properties.is_demo) await saveAd(db, p, adId, "PAUSED");
    await save(db, id, { status: "paused", external_ad_id: adId, simulated });
    await db
      .from("creatives")
      .update({ status: "published", meta_creative_id: p.external_creative_id })
      .eq("id", p.creative_id);
    return { status: "paused", simulated };
  } catch (err) {
    const message =
      err instanceof AdsApiError
        ? err.message
        : "No se pudo subir. Probá de nuevo en un rato";
    if (!(err instanceof AdsApiError))
      console.error(`[anuncio] ${err instanceof Error ? err.message : err}`);
    await save(db, id, { status: "failed", error: message });
    return { status: "failed", simulated, error: message };
  }
}

export type Approver = { id: string; email: string };

/** Lo activa. Quien llama ya revisó que la persona sea administradora de Full House. */
export async function approvePublication(
  db: Db,
  id: string,
  by: Approver,
  opts: { fetch?: FetchLike; now?: Date } = {},
): Promise<{ ok: true; simulated: boolean } | { ok: false; error: string }> {
  const now = (opts.now ?? new Date()).toISOString();
  const p = await load(db, id);
  if (p.status !== "paused" || !p.external_ad_id)
    return { ok: false, error: "Ese anuncio ya no está esperando aprobación." };
  // Si se subió simulado no existe en Meta: no hay nada que activar de verdad.
  if (!p.simulated && simulatedFor(p.properties.is_demo))
    return { ok: false, error: "La conexión con Meta está apagada." };
  if (!p.simulated) {
    const account = p.ad_sets.ad_campaigns.ad_accounts;
    const client = await metaAdsClient(db, account.token_secret_id, opts.fetch);
    if (!client) return { ok: false, error: "Falta el token de Meta." };
    try {
      await setAdStatus(client, p.external_ad_id, "ACTIVE");
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof AdsApiError ? `${err.message}.` : "Meta no respondió.",
      };
    }
  }
  const { data, error } = await db
    .from("ad_publications")
    .update({
      status: "active",
      approved_by: by.id,
      approved_by_email: by.email,
      approved_at: now,
    })
    .eq("id", id)
    .eq("status", "paused")
    .select("id");
  if (error) throw new Error(`anuncio: ${error.message}`);
  if (!data.length)
    return { ok: false, error: "Ese anuncio ya no está esperando aprobación." };
  if (!p.simulated || p.properties.is_demo)
    await saveAd(db, p, p.external_ad_id, "ACTIVE");
  const { error: noLog } = await db.from("audit_log").insert({
    org_id: p.org_id,
    user_id: by.id,
    action: "ad_approved",
    entity: "ad_publications",
    entity_id: id,
    diff: {
      ad: p.ad_name,
      external_id: p.external_ad_id,
      simulated: p.simulated,
    } as NonNullable<Json>,
  });
  if (noLog) throw new Error(`anuncio: ${noLog.message}`);
  return { ok: true, simulated: p.simulated };
}

/** Sigue los videos que Meta estaba procesando. Los deja en pausa, igual que siempre. */
export async function continueUploads(
  db: Db,
  opts: { fetch?: FetchLike; now?: Date } = {},
): Promise<PublishResult[]> {
  const { data } = await strictReads(db)
    .from("ad_publications")
    .select("id")
    .eq("status", "processing")
    .order("created_at")
    .limit(50);
  const out: PublishResult[] = [];
  for (const p of data ?? []) out.push(await publishPaused(db, p.id, opts));
  return out;
}
