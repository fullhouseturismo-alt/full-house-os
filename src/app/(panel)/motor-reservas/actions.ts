"use server";
// Acciones de la web de reservas. Escriben con la sesión de la persona (RLS) y solo si es dueño,
// encargado o Full House. Las fotos van a la carpeta pública con la clave secreta, ya validadas.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { translateHotelTexts } from "@/ai/translate";
import { webTexts } from "@/domain/booking-engine/admin";
import { loadWebOffers } from "@/domain/booking-engine/search";
import {
  BookingEngineSettings,
  bookingEngineSettings,
  HOSTNAME,
} from "@/domain/booking-engine/settings";
import { normalizePhone } from "@/domain/identity/normalize";
import { getPanelContext } from "@/lib/auth";
import type { FormResult } from "@/lib/desk";
import { PHOTOS_BUCKET } from "@/lib/photos";
import { canManage } from "@/lib/permissions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { runAbandonedBookings } from "@/trigger/abandoned-bookings";

const no = (message: string): FormResult => ({ ok: false, message });
const NO_MANAGE = "Eso lo puede hacer solo el dueño o el encargado.";
const FAILED = "No se pudo guardar. Probá de nuevo.";
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
const MAX_PHOTOS = 8;

async function open(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: p } = await db
    .from("properties")
    .select("id, org_id, slug, currency, is_demo, settings")
    .eq("id", id.data)
    .maybeSingle();
  if (!p || !canManage(ctx, p.org_id, p.id)) return null;
  return { db, p, engine: bookingEngineSettings(p.settings) };
}
type Opened = NonNullable<Awaited<ReturnType<typeof open>>>;

async function save(
  { db, p, engine }: Opened,
  patch: Partial<BookingEngineSettings>,
): Promise<boolean> {
  const base = p.settings && typeof p.settings === "object" ? p.settings : {};
  const { data, error } = await db
    .from("properties")
    .update({
      settings: {
        ...base,
        booking_engine: { ...engine, ...patch },
      } as unknown as NonNullable<Json>,
    })
    .eq("id", p.id)
    .select("id");
  revalidatePath("/motor-reservas");
  return !error && data.length === 1;
}

export async function saveBookingEngineAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const phone = str(fd, "whatsapp");
  const whatsapp = phone ? normalizePhone(phone) : "";
  if (whatsapp === null)
    return no("Revisá el WhatsApp: va con código de país y característica.");
  const domain = str(fd, "domain")
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  if (domain && !HOSTNAME.test(domain))
    return no("Revisá el dominio. Ejemplo: reservas.tuhotel.com");
  const pixel = str(fd, "meta_pixel_id");
  if (pixel && !/^\d{5,20}$/.test(pixel))
    return no("El ID del píxel de Meta son solo números.");
  const color = str(fd, "color");
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) return no("Elegí un color.");
  if (domain) {
    // Dos alojamientos no pueden usar el mismo dominio: se mira en todos, no solo en los propios.
    const { count } = await createServiceClient()
      .from("properties")
      .select("id", { count: "exact", head: true })
      .eq("settings->booking_engine->>domain", domain)
      .neq("id", o.p.id);
    if (count) return no("Ese dominio ya lo usa otro alojamiento.");
  }
  const next = BookingEngineSettings.parse({
    ...o.engine,
    enabled: fd.get("enabled") === "on",
    color,
    tagline: str(fd, "tagline").slice(0, 200),
    benefit: str(fd, "benefit").slice(0, 160),
    whatsapp,
    domain,
    meta_pixel_id: pixel,
  });
  if (!(await save(o, next))) return no(FAILED);
  return {
    ok: true,
    message: next.enabled
      ? "Guardado. Tu web de reservas está publicada."
      : "Guardado. Tu web de reservas no está publicada.",
  };
}

/** Tipo real del archivo por sus primeros bytes, no por lo que dice el navegador. */
function imageType(b: Uint8Array): { ext: string; mime: string } | null {
  const hex = (from: number, to: number) =>
    Buffer.from(b.slice(from, to)).toString("hex");
  if (hex(0, 3) === "ffd8ff") return { ext: "jpg", mime: "image/jpeg" };
  if (hex(0, 8) === "89504e470d0a1a0a")
    return { ext: "png", mime: "image/png" };
  if (hex(0, 4) === "52494646" && hex(8, 12) === "57454250")
    return { ext: "webp", mime: "image/webp" };
  return null;
}

/** Sube una imagen para una unidad o, sin unidad, el logo. */
export async function uploadPhotoAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return no("Elegí una foto.");
  if (file.size > 3_000_000) return no("La foto pesa más de 3 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = imageType(bytes);
  if (!type) return no("Subí una foto JPG, PNG o WebP.");
  const unitTypeId = str(fd, "unitTypeId");
  let photos: string[] = [];
  if (unitTypeId) {
    const { data: u } = await o.db
      .from("unit_types")
      .select("photos")
      .eq("id", unitTypeId)
      .eq("property_id", o.p.id)
      .maybeSingle();
    if (!u) return no("No encontramos esa unidad.");
    if (u.photos.length >= MAX_PHOTOS)
      return no(
        `Hasta ${MAX_PHOTOS} fotos por unidad. Sacá una para sumar otra.`,
      );
    photos = u.photos;
  }
  const storage = createServiceClient().storage.from(PHOTOS_BUCKET);
  const path = `${o.p.id}/${crypto.randomUUID()}.${type.ext}`;
  const { error } = await storage.upload(path, bytes, {
    contentType: type.mime,
    cacheControl: "31536000",
  });
  if (error) return no("No se pudo subir la foto. Probá de nuevo.");
  let ok: boolean;
  if (unitTypeId) {
    const { data, error: e } = await o.db
      .from("unit_types")
      .update({ photos: [...photos, path] })
      .eq("id", unitTypeId)
      .select("id");
    ok = !e && data.length === 1;
  } else ok = await save(o, { logo_path: path });
  if (!ok) {
    await storage.remove([path]);
    return no(FAILED);
  }
  if (!unitTypeId && o.engine.logo_path)
    await storage.remove([o.engine.logo_path]);
  revalidatePath("/motor-reservas");
  return { ok: true, message: unitTypeId ? "Foto subida." : "Logo guardado." };
}

export async function removePhotoAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const path = str(fd, "path");
  const unitTypeId = str(fd, "unitTypeId");
  let ok: boolean;
  if (unitTypeId) {
    const { data: u } = await o.db
      .from("unit_types")
      .select("photos")
      .eq("id", unitTypeId)
      .eq("property_id", o.p.id)
      .maybeSingle();
    if (!u?.photos.includes(path)) return no("Esa foto ya no está.");
    const { data, error } = await o.db
      .from("unit_types")
      .update({ photos: u.photos.filter((x) => x !== path) })
      .eq("id", unitTypeId)
      .select("id");
    ok = !error && data.length === 1;
  } else {
    if (!path || o.engine.logo_path !== path) return no("Ese logo ya no está.");
    ok = await save(o, { logo_path: null });
  }
  if (!ok) return no(FAILED);
  // Solo se borran archivos de la carpeta de este alojamiento.
  if (path.startsWith(`${o.p.id}/`))
    await createServiceClient().storage.from(PHOTOS_BUCKET).remove([path]);
  revalidatePath("/motor-reservas");
  return { ok: true };
}

export async function saveDescriptionAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const { data, error } = await o.db
    .from("unit_types")
    .update({ description: str(fd, "description").slice(0, 600) || null })
    .eq("id", str(fd, "unitTypeId"))
    .eq("property_id", o.p.id)
    .select("id");
  if (error || !data.length) return no(FAILED);
  revalidatePath("/motor-reservas");
  return { ok: true, message: "Descripción guardada." };
}

/** Qué extras van con la seña y cuáles se pagan en el hotel. Solo escribe los que cambiaron. */
export async function saveExtraPaymentAction(
  fd: FormData,
): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  for (const offer of await loadWebOffers(o.db, o.p.id, o.p.currency)) {
    const pay = str(fd, `pay-${offer.id}`);
    if (pay !== "deposit" && pay !== "property") continue;
    if ((pay === "deposit") === offer.withDeposit) continue;
    const { data, error } = await o.db
      .from("offers")
      .update({ pay_at_property: pay === "property" })
      .eq("id", offer.id)
      .eq("property_id", o.p.id)
      .select("id");
    if (error || !data.length) return no(FAILED);
  }
  revalidatePath("/motor-reservas");
  return { ok: true, message: "Guardado. Vale para las reservas nuevas." };
}

export async function translateAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const texts = await webTexts(o.db, o.p.id, o.p.currency, o.engine);
  const known = Object.fromEntries(
    texts.flatMap((t) => {
      const v = o.engine.translations[t];
      return v ? [[t, v]] : [];
    }),
  );
  const missing = texts.filter((t) => !known[t]);
  if (!missing.length) return { ok: true, message: "Ya está todo traducido." };
  try {
    const fresh = await translateHotelTexts(
      createServiceClient(),
      o.p.org_id,
      o.p.id,
      missing,
    );
    if (!(await save(o, { translations: { ...known, ...fresh } })))
      return no(FAILED);
    const left = missing.length - Object.keys(fresh).length;
    return {
      ok: true,
      message: left
        ? `Faltaron ${left} textos. Tocá Traducir de nuevo.`
        : "Listo: tus textos ya se ven en inglés y portugués.",
    };
  } catch (err) {
    console.error("traducción de la web de reservas", err);
    return no("No se pudo traducir ahora. Probá de nuevo en un rato.");
  }
}

/** Solo en la demo: corre el recordatorio sin esperar las 2 horas. */
export async function remindNowAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  if (!o.p.is_demo)
    return no("Esto es solo para el alojamiento de demostración.");
  const { data: f } = await o.db
    .from("quote_followups")
    .select("id")
    .eq("id", str(fd, "followupId"))
    .eq("property_id", o.p.id)
    .maybeSingle();
  if (!f) return no("No encontramos ese recordatorio.");
  const r = await runAbandonedBookings(createServiceClient(), new Date(), {
    propertyId: o.p.id,
    followupId: f.id,
  });
  revalidatePath("/motor-reservas");
  if (r.sent) return { ok: true, message: "Recordatorio generado." };
  if (r.rescheduled)
    return {
      ok: true,
      message:
        "Ahora es tarde o temprano para escribirle: quedó para el próximo horario permitido.",
    };
  if (r.failed) return no("El recordatorio falló. Probá de nuevo.");
  return { ok: true, message: "No salió. El motivo está en la lista." };
}
