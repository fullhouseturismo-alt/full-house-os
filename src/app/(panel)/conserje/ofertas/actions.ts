"use server";
// Catálogo de ofertas. Escribe con la sesión de la persona (RLS) y solo dueño, encargado o Full House.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  CATALOG_TEMPLATES,
  OfferInput,
  type TemplateKey,
} from "@/domain/offers/catalog";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { imageType } from "@/lib/image-type";
import { parseMoneyToCents } from "@/lib/money";
import { canManage } from "@/lib/permissions";
import { PHOTOS_BUCKET } from "@/lib/photos";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

const no = (message: string): FormResult => ({ ok: false, message });
const FAILED = "No se pudo guardar. Probá de nuevo.";
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};

async function open(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: p } = await db
    .from("properties")
    .select("id, org_id, currency")
    .eq("id", id.data)
    .maybeSingle();
  if (!p || !canManage(ctx, p.org_id, p.id)) return null;
  return { db, p };
}

export async function saveOfferAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const cap = str(fd, "daily_capacity");
  const parsed = OfferInput.safeParse({
    name: str(fd, "name"),
    description: str(fd, "description"),
    category: str(fd, "category"),
    segments: fd.getAll("segments"),
    windows: fd.getAll("windows"),
    daily_capacity: cap ? Number(cap) : null,
    active: fd.get("active") === "on",
  });
  if (!parsed.success)
    return no(parsed.error.issues[0]?.message ?? "Revisá los datos.");
  const money = (k: string) => {
    const v = str(fd, k);
    const cents = v ? parseMoneyToCents(v) : 0n;
    return cents === null || cents < 0n || cents > 100_000_000_00n
      ? null
      : Number(cents);
  };
  const price = money("price");
  const cost = money("cost");
  if (price === null || cost === null)
    return no("Revisá el precio y el costo. Ejemplo: 14.000");
  if (parsed.data.active && price <= 0)
    return no("Para activarla falta el precio.");
  if (parsed.data.active && cost > price)
    return no(
      "El costo es más alto que el precio: perdés plata con cada venta.",
    );
  const row = {
    ...parsed.data,
    description: parsed.data.description || null,
    price_cents: price,
    cost_cents: cost,
    currency: o.p.currency === "USD" ? "USD" : "ARS",
  };
  const offerId = str(fd, "offerId");
  if (offerId) {
    const { data, error } = await o.db
      .from("offers")
      .update(row)
      .eq("id", offerId)
      .eq("property_id", o.p.id)
      .select("id");
    if (error || !data.length) return no(FAILED);
  } else {
    const { error } = await o.db
      .from("offers")
      .insert({ ...row, org_id: o.p.org_id, property_id: o.p.id });
    if (error) return no(FAILED);
  }
  revalidatePath("/conserje/ofertas");
  return { ok: true, message: offerId ? "Guardado." : "Oferta creada." };
}

/** Suma las ofertas de una plantilla, apagadas y sin precio. Las que ya existen no se tocan. */
export async function addTemplatesAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const key = str(fd, "template");
  if (!Object.hasOwn(CATALOG_TEMPLATES, key))
    return no("Elegí un tipo de alojamiento.");
  const { data: current, error: readError } = await o.db
    .from("offers")
    .select("name")
    .eq("property_id", o.p.id);
  if (readError) return no(FAILED);
  const names = new Set(current.map((x) => x.name.toLowerCase()));
  const rows = CATALOG_TEMPLATES[key as TemplateKey].offers.filter(
    (t) => !names.has(t.name.toLowerCase()),
  );
  if (!rows.length) return no("Esas ofertas ya están en tu catálogo.");
  const { error } = await o.db.from("offers").insert(
    rows.map((t) => ({
      ...t,
      org_id: o.p.org_id,
      property_id: o.p.id,
      price_cents: 0,
      cost_cents: 0,
      currency: o.p.currency === "USD" ? "USD" : "ARS",
      active: false,
    })),
  );
  if (error) return no(FAILED);
  revalidatePath("/conserje/ofertas");
  return {
    ok: true,
    message: `Sumamos ${rows.length} ofertas apagadas. Ponele precio y costo a las que quieras vender.`,
  };
}

export async function offerPhotoAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const id = z.uuid().safeParse(fd.get("offerId"));
  if (!id.success) return no("No encontré esa oferta.");
  const { data: offer } = await o.db
    .from("offers")
    .select("id, image_path")
    .eq("id", id.data)
    .eq("property_id", o.p.id)
    .maybeSingle();
  if (!offer) return no("No encontré esa oferta.");
  const storage = createServiceClient().storage.from(PHOTOS_BUCKET);
  const file = fd.get("file");
  let path: string | null = null;
  if (file instanceof File) {
    if (file.size === 0 || file.size > 3_000_000)
      return no("La foto pesa más de 3 MB.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = imageType(bytes);
    if (!type) return no("Subí una foto JPG, PNG o WebP.");
    path = `${o.p.id}/${crypto.randomUUID()}.${type.ext}`;
    const { error } = await storage.upload(path, bytes, {
      contentType: type.mime,
      cacheControl: "31536000",
    });
    if (error) return no("No se pudo subir la foto. Probá de nuevo.");
  }
  const { data, error } = await o.db
    .from("offers")
    .update({ image_path: path })
    .eq("id", offer.id)
    .select("id");
  if (error || !data.length) {
    if (path) await storage.remove([path]);
    return no(FAILED);
  }
  // Solo se borran archivos de la carpeta de este alojamiento.
  if (offer.image_path?.startsWith(`${o.p.id}/`))
    await storage.remove([offer.image_path]);
  revalidatePath("/conserje/ofertas");
  return { ok: true, message: path ? "Foto subida." : "Foto sacada." };
}
