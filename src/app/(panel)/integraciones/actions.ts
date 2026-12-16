"use server";
// Cuentas de Meta, Google, TikTok y GA4 de cada alojamiento. Los ids se guardan a la vista; las claves
// van a Vault y nunca vuelven a la pantalla. Solo dueño, encargado o Full House.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  BookingEngineSettings,
  bookingEngineSettings,
} from "@/domain/booking-engine/settings";
import {
  GoogleIds,
  GoogleManagerIds,
  MetaIds,
} from "@/domain/conversions/settings";
import { getPanelContext } from "@/lib/auth";
import { NO_MANAGE, type FormResult } from "@/lib/desk";
import { canManage } from "@/lib/permissions";
import type { Json } from "@/lib/supabase/database.types";
import { createClient, createServiceReader } from "@/lib/supabase/server";

const no = (message: string): FormResult => ({ ok: false, message });
const FAILED = "No se pudo guardar. Probá de nuevo.";
const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};
type Provider = "meta_ads" | "google_ads" | "tiktok_ads" | "ga4";

async function open(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  if (!id.success) return null;
  const ctx = await getPanelContext();
  const db = await createClient();
  const { data: p } = await db
    .from("properties")
    .select("id, org_id, settings")
    .eq("id", id.data)
    .maybeSingle();
  return p && canManage(ctx, p.org_id, p.id) ? { db, p } : null;
}
type Opened = NonNullable<Awaited<ReturnType<typeof open>>>;

/** Ids que necesita el navegador: quedan en la configuración de la web de reservas. */
async function savePublicId(
  { db, p }: Opened,
  patch: Partial<BookingEngineSettings>,
): Promise<boolean> {
  const base = p.settings && typeof p.settings === "object" ? p.settings : {};
  const { data, error } = await db
    .from("properties")
    .update({
      settings: {
        ...base,
        booking_engine: { ...bookingEngineSettings(p.settings), ...patch },
      } as unknown as NonNullable<Json>,
    })
    .eq("id", p.id)
    .select("id");
  return !error && data.length === 1;
}

async function saveIntegration(
  { p }: Opened,
  provider: Provider,
  ids: Record<string, string>,
  key: string,
): Promise<boolean> {
  const db = await createServiceReader();
  let secretId: string | undefined;
  if (key) {
    const { data, error } = await db.rpc("store_secret", {
      p_secret: key,
      p_name: `${provider}:${p.id}`,
      p_description: "Clave para enviar conversiones",
    });
    if (error || !data) return false;
    secretId = data;
  }
  const { error } = await db.from("integrations").upsert(
    {
      org_id: p.org_id,
      property_id: p.id,
      provider,
      external_ids: ids,
      status: "active",
      last_error: null,
      ...(secretId && { secret_id: secretId }),
    },
    { onConflict: "org_id,property_id,provider" },
  );
  return !error;
}

/** Una clave tiene letras, números y algún símbolo, sin espacios. */
const badKey = (key: string) =>
  key !== "" && !/^[\w.|\-~+/=]{8,600}$/.test(key);
const BAD_KEY = "Esa clave no parece completa. Copiala de nuevo, sin espacios.";

async function finish(ok: boolean): Promise<FormResult> {
  revalidatePath("/integraciones");
  return ok ? { ok: true, message: "Guardado." } : no(FAILED);
}

export async function saveMetaAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const pixel = str(fd, "pixel");
  const ids = {
    test_event_code: str(fd, "test_event_code"),
    messaging_dataset_id: str(fd, "messaging_dataset_id"),
  };
  const key = str(fd, "key");
  if (pixel && !/^\d{5,20}$/.test(pixel))
    return no("El ID del píxel de Meta son solo números.");
  const clean = MetaIds.parse(ids);
  if (clean.messaging_dataset_id !== ids.messaging_dataset_id)
    return no("El conjunto de datos de WhatsApp son solo números.");
  if (clean.test_event_code !== ids.test_event_code)
    return no("El código de prueba son letras y números. Ejemplo: TEST12345");
  if (badKey(key)) return no(BAD_KEY);
  return finish(
    (await savePublicId(o, { meta_pixel_id: pixel })) &&
      (await saveIntegration(o, "meta_ads", clean, key)),
  );
}

export async function saveGoogleAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const ids = {
    customer_id: str(fd, "customer_id").replace(/[\s-]/g, ""),
    lead_action_id: str(fd, "lead_action_id"),
    deposit_action_id: str(fd, "deposit_action_id"),
  };
  const clean = GoogleIds.parse(ids);
  if (clean.customer_id !== ids.customer_id)
    return no("El número de cuenta tiene 10 cifras. Ejemplo: 123-456-7890");
  if (
    clean.lead_action_id !== ids.lead_action_id ||
    clean.deposit_action_id !== ids.deposit_action_id
  )
    return no("Los ID de las acciones de conversión son solo números.");
  return finish(await saveIntegration(o, "google_ads", clean, ""));
}

export async function saveTikTokAction(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const pixel = str(fd, "pixel").toUpperCase();
  const key = str(fd, "key");
  if (pixel && !/^[A-Z0-9]{10,40}$/.test(pixel))
    return no("El código del píxel de TikTok son letras y números.");
  if (badKey(key)) return no(BAD_KEY);
  return finish(
    (await savePublicId(o, { tiktok_pixel_code: pixel })) &&
      (await saveIntegration(o, "tiktok_ads", {}, key)),
  );
}

export async function saveGa4Action(fd: FormData): Promise<FormResult> {
  const o = await open(fd);
  if (!o) return no(NO_MANAGE);
  const id = str(fd, "measurement_id").toUpperCase();
  const key = str(fd, "key");
  if (id && !/^G-[A-Z0-9]{4,20}$/.test(id))
    return no("El ID de medición empieza con G-. Ejemplo: G-AB12CD34EF");
  if (badKey(key)) return no(BAD_KEY);
  return finish(
    (await savePublicId(o, { ga4_measurement_id: id })) &&
      (await saveIntegration(o, "ga4", {}, key)),
  );
}

/** Número de la cuenta administradora. La conexión en sí la hace el botón "Conectar con Google". */
export async function saveGoogleManagerAction(
  fd: FormData,
): Promise<FormResult> {
  const ctx = await getPanelContext();
  if (!ctx.isAgencyAdmin) return no("Eso lo puede hacer solo Full House.");
  const raw = str(fd, "login_customer_id").replace(/[\s-]/g, "");
  const ids = GoogleManagerIds.parse({ login_customer_id: raw });
  if (!raw || ids.login_customer_id !== raw)
    return no("El número de cuenta tiene 10 cifras. Ejemplo: 123-456-7890");
  const db = await createServiceReader();
  const { data: org } = await db
    .from("organizations")
    .select("id")
    .eq("slug", "full-house")
    .single();
  if (!org) return no(FAILED);
  const { error } = await db.from("integrations").upsert(
    {
      org_id: org.id,
      property_id: null,
      provider: "google_ads",
      external_ids: ids,
    },
    { onConflict: "org_id,property_id,provider" },
  );
  return finish(!error);
}
