"use server";
// Acciones de Creativos: subir una pieza, pedir un brief, armar el anuncio (sube en pausa) y aprobarlo.
// Armar lo hace quien maneja el alojamiento; aprobar, solo la administración de Full House.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adWording, BriefError, generateBrief } from "@/ai/creative/brief";
import {
  adName,
  CREATIVES_BUCKET,
  EXT,
  fileKind,
  FormatSchema,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_WA,
  waProblems,
} from "@/domain/creatives/library";
import {
  approvePublication,
  newAdCode,
  publishPaused,
  type PublishResult,
} from "@/integrations/ad-publish";
import { getPanelContext } from "@/lib/auth";
import { toLocalDateString } from "@/lib/dates";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string) => ({ ok: false as const, message });
const FAILED = "No se pudo guardar. Probá de nuevo.";
const NOT_FOUND = "No encontré esa pieza.";
const refresh = () => revalidatePath("/creativos", "layout");

async function open(propertyId: unknown) {
  const ctx = await getPanelContext();
  const p = ctx.properties.find((x) => x.id === propertyId);
  if (!p || !canManage(ctx, p.orgId, p.id)) return null;
  const db = await createClient();
  const { data } = await db.rpc("can_read", {
    target: p.orgId,
    area: "marketing",
  });
  return data === true ? { ctx, p, db } : null;
}

const Text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

// ---------- Subir ----------

/** Permiso para subir un solo archivo directo al depósito, sin pasar por el servidor de la app. */
export async function startUploadAction(input: {
  propertyId: string;
  mime: string;
  size: number;
}): Promise<
  { ok: true; path: string; token: string } | { ok: false; message: string }
> {
  const o = await open(input.propertyId);
  if (!o) return no(NO_MANAGE);
  const ext = Object.hasOwn(EXT, input.mime) ? EXT[input.mime] : undefined;
  if (!ext) return no("Subí una foto JPG o PNG, o un video MP4 o MOV.");
  const video = input.mime.startsWith("video/");
  if (!(input.size > 0)) return no("El archivo está vacío.");
  if (input.size > (video ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES))
    return no(
      video
        ? "El video pesa más de 50 MB. Exportalo en 1080p y probá de nuevo."
        : "La foto pesa más de 10 MB.",
    );
  if (!rateLimit(`creativo:${o.p.id}`, 60, 60 * 60_000))
    return no("Subiste muchos archivos seguidos. Esperá un rato.");
  const path = `${o.p.orgId}/${o.p.id}/${crypto.randomUUID()}.${ext}`;
  const { data, error } = await createServiceClient()
    .storage.from(CREATIVES_BUCKET)
    .createSignedUploadUrl(path);
  if (error) return no("No se pudo empezar la subida. Probá de nuevo.");
  return { ok: true, path, token: data.token };
}

/** Los primeros bytes del archivo ya subido, para ver que sea lo que dice ser. */
async function firstBytes(path: string): Promise<Uint8Array | null> {
  const { data, error } = await createServiceClient()
    .storage.from(CREATIVES_BUCKET)
    .createSignedUrl(path, 60);
  if (error) return null;
  try {
    const res = await fetch(data.signedUrl, {
      headers: { Range: "bytes=0-31" },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    // Se lee entero a propósito: son 32 bytes, y cortar la lectura a la mitad deja el pedido colgado.
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

const Finish = z.object({
  path: z.string().max(200),
  creativeId: z.uuid().nullish(),
  name: Text(80),
  angle: Text(60),
  personaId: z.uuid().nullish(),
  format: FormatSchema,
});

export async function finishUploadAction(input: {
  propertyId: string;
  path: string;
  creativeId?: string | null;
  name?: string;
  angle?: string;
  personaId?: string | null;
  format: string;
}): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const o = await open(input.propertyId);
  if (!o) return no(NO_MANAGE);
  const v = Finish.safeParse(input);
  if (!v.success) return no("Revisá los datos de la pieza.");
  const d = v.data;
  const folder = `${o.p.orgId}/${o.p.id}/`;
  if (
    !d.path.startsWith(folder) ||
    !/^[\w-]+\.\w+$/.test(d.path.slice(folder.length))
  )
    return no(NOT_FOUND);
  const bucket = createServiceClient().storage.from(CREATIVES_BUCKET);
  const [info, bytes] = await Promise.all([
    bucket.info(d.path),
    firstBytes(d.path),
  ]);
  const kind = bytes && fileKind(bytes);
  if (info.error || !kind) {
    await bucket.remove([d.path]);
    return no(
      "El archivo no se puede leer. Subí una foto JPG o PNG, o un video MP4 o MOV.",
    );
  }
  const file = {
    asset_paths: [d.path],
    kind,
    file_mime: info.data.contentType ?? null,
    file_bytes: info.data.size ?? null,
    status: "approved",
  };
  if (d.creativeId) {
    const { data: old } = await o.db
      .from("creatives")
      .select("id, kind, asset_paths, status")
      .eq("id", d.creativeId)
      .eq("property_id", o.p.id)
      .maybeSingle();
    if (!old || old.status === "published") {
      await bucket.remove([d.path]);
      return no(
        old
          ? "Esa pieza ya se publicó. Subí el archivo nuevo como otra pieza."
          : NOT_FOUND,
      );
    }
    const { data, error } = await o.db
      .from("creatives")
      .update({ ...file, format: kind === "video" ? "reel" : "static" })
      .eq("id", old.id)
      .select("id");
    if (error || !data.length) return no(FAILED);
    const before = old.asset_paths.filter((x) => x.startsWith(folder));
    if (before.length) await bucket.remove(before);
    refresh();
    return { ok: true, id: old.id };
  }
  if (!d.name) {
    await bucket.remove([d.path]);
    return no("Ponele un nombre a la pieza.");
  }
  if (d.personaId) {
    const { data: persona } = await o.db
      .from("personas")
      .select("id")
      .eq("id", d.personaId)
      .eq("property_id", o.p.id)
      .maybeSingle();
    if (!persona) return no("No encontré ese tipo de huésped.");
  }
  const { data, error } = await o.db
    .from("creatives")
    .insert({
      ...file,
      org_id: o.p.orgId,
      property_id: o.p.id,
      name: d.name,
      angle: d.angle,
      persona_id: d.personaId ?? null,
      format:
        kind === "video" ? "reel" : d.format === "reel" ? "static" : d.format,
      source: "upload",
      created_by: o.ctx.user.id,
    })
    .select("id")
    .single();
  if (error) {
    await bucket.remove([d.path]);
    return no(FAILED);
  }
  refresh();
  return { ok: true, id: data.id };
}

// ---------- Editar ----------

export async function saveCreativeAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = z
    .object({
      id: z.uuid(),
      name: z.string().trim().min(2).max(80),
      angle: Text(60),
      personaId: z.union([z.uuid(), z.literal("")]),
    })
    .safeParse(Object.fromEntries(fd));
  if (!v.success) return no("Poné un nombre de hasta 80 letras.");
  const { data, error } = await o.db
    .from("creatives")
    .update({
      name: v.data.name,
      angle: v.data.angle,
      persona_id: v.data.personaId || null,
    })
    .eq("id", v.data.id)
    .eq("property_id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  refresh();
  return { ok: true, message: "Guardado." };
}

export async function archiveCreativeAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return no(NO_MANAGE);
  const { data: c } = await o.db
    .from("creatives")
    .select("id, status, asset_paths, ads(id), ad_publications(id)")
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .maybeSingle();
  if (!c) return no(NOT_FOUND);
  const back =
    c.ads.length || c.ad_publications.length
      ? "published"
      : c.asset_paths.length
        ? "approved"
        : "idea";
  const status = c.status === "archived" ? back : "archived";
  const { error } = await o.db
    .from("creatives")
    .update({ status })
    .eq("id", c.id);
  if (error) return no(FAILED);
  refresh();
  return {
    ok: true,
    message:
      status === "archived" ? "Archivada." : "De vuelta en la biblioteca.",
  };
}

// ---------- Brief ----------

export async function generateBriefAction(
  fd: FormData,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = z
    .object({
      personaId: z.uuid(),
      format: z.enum(["reel", "static"]),
      note: z.string().trim().max(400).default(""),
      gift: z.string().trim().max(120).default(""),
    })
    .safeParse(Object.fromEntries(fd));
  if (!v.success) return no("Elegí un tipo de huésped y un formato.");
  if (!rateLimit(`brief:${o.p.id}`, 10, 15 * 60_000))
    return no("Pediste varios briefs seguidos. Esperá unos minutos.");
  try {
    const r = await generateBrief(createServiceClient(), o.p.id, v.data, {
      userId: o.ctx.user.id,
    });
    refresh();
    return { ok: true, id: r.id };
  } catch (err) {
    if (err instanceof BriefError) return no(err.message);
    console.error(`[brief] ${err instanceof Error ? err.message : "error"}`);
    return no("No se pudo armar el brief. Probá de nuevo en un rato.");
  }
}

// ---------- Anuncio ----------

const said = (r: PublishResult): FormResult => {
  if (r.status === "paused")
    return {
      ok: true,
      message: r.simulated
        ? "Listo, en pausa. Es simulado: no se subió nada a Meta. Lo ves en Para aprobar."
        : "Listo: está en Meta, en pausa. Lo ves en Para aprobar.",
    };
  if (r.status === "processing")
    return {
      ok: true,
      message:
        "Meta está procesando el video. Puede tardar unos minutos: seguí desde Para aprobar.",
    };
  if (r.status === "busy") return no("Ya se está subiendo. Esperá un momento.");
  return no(`${r.error}. Quedó guardado en Para aprobar.`);
};

const Ad = z.object({
  creativeId: z.uuid(),
  adSetId: z.uuid(),
  headline: z.string().trim().min(3).max(60),
  body: z.string().trim().min(20).max(1500),
  waMessage: z
    .string()
    .trim()
    .min(10)
    .max(MAX_WA - 20),
});

export async function createAdAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd.get("propertyId"));
  if (!o) return no(NO_MANAGE);
  const v = Ad.safeParse(Object.fromEntries(fd));
  if (!v.success) {
    const where = v.error.issues[0]?.path[0];
    return no(
      where === "adSetId"
        ? "Elegí el conjunto donde va el anuncio."
        : where === "headline"
          ? "El título lleva entre 3 y 60 letras."
          : where === "body"
            ? "El texto lleva entre 20 y 1.500 letras."
            : where === "waMessage"
              ? "El mensaje de WhatsApp lleva entre 10 y 280 letras."
              : "Revisá los datos del anuncio.",
    );
  }
  const d = v.data;
  const problems = [
    ...adWording([d.headline, d.body, d.waMessage]),
    ...waProblems(d.waMessage),
  ];
  if (problems.length) return no(problems.join(" "));
  const [{ data: c }, { data: set }, { data: prop }] = await Promise.all([
    o.db
      .from("creatives")
      .select("id, angle, format, kind, asset_paths, status, personas(name)")
      .eq("id", d.creativeId)
      .eq("property_id", o.p.id)
      .maybeSingle(),
    o.db
      .from("ad_sets")
      .select(
        "id, ad_campaigns!inner(ad_accounts!inner(property_id, platform))",
      )
      .eq("id", d.adSetId)
      .maybeSingle(),
    o.db.from("properties").select("timezone").eq("id", o.p.id).single(),
  ]);
  if (!c) return no(NOT_FOUND);
  if (!c.asset_paths.length)
    return no("Primero subí la foto o el video de esta pieza.");
  if (c.status === "archived") return no("Esa pieza está archivada.");
  const account = set?.ad_campaigns.ad_accounts;
  if (!set || account?.property_id !== o.p.id || account.platform !== "meta")
    return no("Elegí un conjunto de Meta de este alojamiento.");
  const service = createServiceClient();
  const { data: row, error } = await service
    .from("ad_publications")
    .insert({
      org_id: o.p.orgId,
      property_id: o.p.id,
      creative_id: c.id,
      ad_set_id: set.id,
      ad_name: adName({
        hotel: o.p.name,
        persona: c.personas?.name ?? null,
        angle: c.angle,
        format: FormatSchema.catch("static").parse(c.format),
        day: toLocalDateString(new Date(), prop!.timezone),
      }),
      headline: d.headline,
      body: d.body,
      wa_message: d.waMessage,
      ad_code: newAdCode(),
      created_by: o.ctx.user.id,
      created_by_email: o.ctx.user.email,
    })
    .select("id")
    .single();
  if (error) return no(FAILED);
  const r = await publishPaused(service, row.id);
  refresh();
  revalidatePath("/pauta", "layout");
  return said(r);
}

async function publication(fd: FormData) {
  const o = await open(fd.get("propertyId"));
  const id = z.uuid().safeParse(fd.get("id"));
  if (!o || !id.success) return null;
  const { data } = await o.db
    .from("ad_publications")
    .select("id, status")
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .maybeSingle();
  return data ? { ...o, ad: data } : null;
}

export async function retryAdAction(fd: FormData): Promise<FormResult> {
  const o = await publication(fd);
  if (!o) return no(NO_MANAGE);
  const r = await publishPaused(createServiceClient(), o.ad.id);
  refresh();
  return said(r);
}

export async function approveAdAction(fd: FormData): Promise<FormResult> {
  const o = await publication(fd);
  if (!o) return no(NO_MANAGE);
  if (!o.ctx.isAgencyAdmin) return no("Los anuncios los activa Full House.");
  const r = await approvePublication(
    createServiceClient(),
    o.ad.id,
    o.ctx.user,
  );
  if (!r.ok) return no(r.error);
  refresh();
  revalidatePath("/pauta", "layout");
  return {
    ok: true,
    message: r.simulated
      ? "Aprobado. Es simulado: en Meta no se activó nada."
      : "Aprobado y activo en Meta.",
  };
}

export async function discardAdAction(fd: FormData): Promise<FormResult> {
  const o = await publication(fd);
  if (!o) return no(NO_MANAGE);
  const { data, error } = await createServiceClient()
    .from("ad_publications")
    .update({ status: "discarded" })
    .eq("id", o.ad.id)
    .in("status", ["draft", "failed", "processing", "paused"])
    .select("id");
  if (error || !data.length) return no("Ese anuncio ya no se puede descartar.");
  refresh();
  return { ok: true, message: "Descartado. En Meta sigue en pausa." };
}
