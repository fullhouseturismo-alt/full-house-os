// Marketing API de Meta, escritura: subir una foto o un video, crear el creativo con botón de WhatsApp,
// crear el anuncio SIEMPRE en pausa, activarlo, pausarlo y cambiar el presupuesto de un conjunto.
// Controlado contra la documentación oficial el 22/12/2026; sin probar con una cuenta real.
import { z } from "zod";
import { AdsApiError } from "../ads-types";
import { metaRequest, type MetaAdsClient } from "./ads";

const Id = z.object({ id: z.string().min(1) });
const parse = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const r = schema.safeParse(body);
  if (!r.success)
    throw new AdsApiError("Meta contestó algo que no se entiende", "request");
  return r.data;
};
const post = (c: MetaAdsClient, path: string, body: unknown) =>
  metaRequest(c, path, { method: "POST", body });

/** Devuelve el hash con el que después se usa la foto. */
export async function uploadImage(
  c: MetaAdsClient,
  accountId: string,
  bytes: Uint8Array,
): Promise<string> {
  const { body } = await post(c, `${accountId}/adimages`, {
    bytes: Buffer.from(bytes).toString("base64"),
  });
  const r = parse(
    z.object({ images: z.record(z.string(), z.object({ hash: z.string() })) }),
    body,
  );
  const first = Object.values(r.images)[0];
  if (!first)
    throw new AdsApiError("Meta no confirmó la foto subida", "request");
  return first.hash;
}

/** Meta baja el video de un link que vence. Devuelve el id; procesarlo tarda. */
export async function uploadVideo(
  c: MetaAdsClient,
  accountId: string,
  fileUrl: string,
  name: string,
): Promise<string> {
  const { body } = await post(c, `${accountId}/advideos`, {
    file_url: fileUrl,
    name,
  });
  return parse(Id, body).id;
}

export async function videoState(
  c: MetaAdsClient,
  videoId: string,
): Promise<{
  state: "ready" | "processing" | "error";
  thumbnail: string | null;
}> {
  const { body } = await metaRequest(c, videoId, {
    query: { fields: "status,thumbnails{uri,is_preferred}" },
  });
  const v = parse(
    z.object({
      status: z.object({ video_status: z.string() }),
      thumbnails: z
        .object({
          data: z.array(
            z.object({ uri: z.string(), is_preferred: z.boolean().optional() }),
          ),
        })
        .optional(),
    }),
    body,
  );
  const list = v.thumbnails?.data ?? [];
  const thumbnail = (list.find((t) => t.is_preferred) ?? list[0])?.uri ?? null;
  const s = v.status.video_status;
  if (s === "error" || s === "expired") return { state: "error", thumbnail };
  // Sin miniatura todavía no se puede armar el anuncio.
  return {
    state: s === "ready" && thumbnail ? "ready" : "processing",
    thumbnail,
  };
}

/** Página del conjunto y si manda a WhatsApp. El anuncio sale firmado por esa página. */
export async function adsetPage(
  c: MetaAdsClient,
  adsetId: string,
): Promise<string> {
  const { body } = await metaRequest(c, adsetId, {
    query: { fields: "destination_type,promoted_object" },
  });
  const s = parse(
    z.object({
      destination_type: z.string().nullish(),
      promoted_object: z.object({ page_id: z.string().optional() }).nullish(),
    }),
    body,
  );
  if (!s.destination_type?.includes("WHATSAPP"))
    throw new AdsApiError(
      "Ese conjunto no lleva a WhatsApp: elegí otro",
      "request",
    );
  if (!s.promoted_object?.page_id)
    throw new AdsApiError(
      "Ese conjunto no tiene una página de Facebook",
      "request",
    );
  return s.promoted_object.page_id;
}

export type CreativeInput = {
  name: string;
  pageId: string;
  headline: string;
  body: string;
  /** Mensaje ya escrito para el huésped, con el código del anuncio. */
  waMessage: string;
  greeting: string;
  media:
    | { kind: "image"; hash: string }
    | { kind: "video"; videoId: string; thumbnail: string };
};

/** El pedido tal como viaja a Meta. Aparte para poder probarlo. */
export function creativePayload(p: CreativeInput) {
  const page_welcome_message = JSON.stringify({
    type: "VISUAL_EDITOR",
    version: 2,
    landing_screen_type: "welcome_message",
    media_type: "text",
    text_format: {
      customer_action_type: "autofill_message",
      message: {
        autofill_message: { content: p.waMessage },
        text: p.greeting,
      },
    },
  });
  const call_to_action = {
    type: "WHATSAPP_MESSAGE",
    value: {
      app_destination: "WHATSAPP",
      link: "https://api.whatsapp.com/send",
    },
  };
  return {
    name: p.name,
    object_story_spec: {
      page_id: p.pageId,
      ...(p.media.kind === "image"
        ? {
            link_data: {
              name: p.headline,
              message: p.body,
              image_hash: p.media.hash,
              link: "https://api.whatsapp.com/send",
              page_welcome_message,
              call_to_action,
            },
          }
        : {
            video_data: {
              title: p.headline,
              message: p.body,
              video_id: p.media.videoId,
              image_url: p.media.thumbnail,
              page_welcome_message,
              call_to_action,
            },
          }),
    },
  };
}

export async function createCreative(
  c: MetaAdsClient,
  accountId: string,
  p: CreativeInput,
): Promise<string> {
  const { body } = await post(
    c,
    `${accountId}/adcreatives`,
    creativePayload(p),
  );
  return parse(Id, body).id;
}

/** No recibe el estado a propósito: un anuncio nuevo nace siempre en pausa. */
export async function createPausedAd(
  c: MetaAdsClient,
  accountId: string,
  p: { name: string; adsetId: string; creativeId: string },
): Promise<string> {
  const { body } = await post(c, `${accountId}/ads`, {
    name: p.name,
    adset_id: p.adsetId,
    creative: { creative_id: p.creativeId },
    status: "PAUSED",
  });
  return parse(Id, body).id;
}

export async function setAdStatus(
  c: MetaAdsClient,
  adId: string,
  status: "ACTIVE" | "PAUSED",
): Promise<void> {
  await post(c, adId, { status });
}

export async function setAdsetBudget(
  c: MetaAdsClient,
  adsetId: string,
  dailyCents: number,
): Promise<void> {
  await post(c, adsetId, { daily_budget: dailyCents });
}
