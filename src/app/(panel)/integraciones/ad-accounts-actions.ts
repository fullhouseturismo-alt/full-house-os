"use server";
// Qué cuenta publicitaria es de cada alojamiento. Lo hace solo Full House: su acceso ve las cuentas de
// todos los hoteles, y un hotel no puede mirar ni conectar la de otro.
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { GoogleIds } from "@/domain/conversions/settings";
import {
  adsMode,
  googleAdsClient,
  metaAdsClient,
} from "@/integrations/ads-ingest";
import { AdsApiError, type AdAccountInfo } from "@/integrations/ads-types";
import { googleAccount } from "@/integrations/google-ads/reports";
import { listMetaAccounts } from "@/integrations/meta/ads";
import { getPanelContext } from "@/lib/auth";
import type { FormResult } from "@/lib/desk";
import { createClient, createServiceReader } from "@/lib/supabase/server";

const no = (message: string): FormResult => ({ ok: false, message });
const ONLY_US = "Eso lo puede hacer solo Full House.";
const FAILED = "No se pudo guardar. Probá de nuevo.";

async function open(fd: FormData) {
  const id = z.uuid().safeParse(fd.get("propertyId"));
  const ctx = await getPanelContext();
  if (!id.success || !ctx.isAgencyAdmin) return null;
  const { data } = await (
    await createClient()
  )
    .from("properties")
    .select("id, org_id, is_demo")
    .eq("id", id.data)
    .maybeSingle();
  return data;
}

async function connect(
  p: NonNullable<Awaited<ReturnType<typeof open>>>,
  platform: "meta" | "google",
  a: AdAccountInfo,
): Promise<FormResult> {
  if (a.currency !== "ARS" && a.currency !== "USD")
    return no(
      `Esa cuenta gasta en ${a.currency}. Por ahora se pueden conectar cuentas en pesos o en dólares.`,
    );
  const db = await createServiceReader();
  const { data: taken } = await db
    .from("ad_accounts")
    .select("id")
    .eq("platform", platform)
    .eq("external_id", a.id)
    .or(`property_id.is.null,property_id.neq.${p.id}`)
    .limit(1);
  if (taken?.length) return no("Esa cuenta ya es de otro alojamiento.");
  const { error } = await db.from("ad_accounts").upsert(
    {
      org_id: p.org_id,
      property_id: p.id,
      platform,
      external_id: a.id,
      name: a.name,
      currency: a.currency,
      timezone: a.timezone,
      status: "active",
      last_error: null,
      connected_at: new Date().toISOString(),
    },
    { onConflict: "org_id,platform,external_id" },
  );
  if (error) return no(FAILED);
  revalidatePath("/integraciones");
  revalidatePath("/pauta");
  return {
    ok: true,
    message: `Conectada: ${a.name}. Los números bajan a las 5.30, o ahora desde Pauta con "Actualizar ahora".`,
  };
}

const failed = (err: unknown): FormResult => {
  if (err instanceof AdsApiError) return no(`${err.message}.`);
  throw err;
};

export async function connectMetaAccountAction(
  fd: FormData,
): Promise<FormResult> {
  const p = await open(fd);
  if (!p) return no(ONLY_US);
  if (p.is_demo) return no("Un alojamiento de demostración no se conecta.");
  const id = z
    .string()
    .regex(/^act_\d{5,25}$/)
    .safeParse(fd.get("account"));
  if (!id.success) return no("Elegí una cuenta de la lista.");
  if (adsMode("meta") !== "live")
    return no("La lectura de Meta está en modo simulado.");
  try {
    const client = await metaAdsClient(await createServiceReader(), null);
    if (!client) return no("Falta el acceso de Full House a Meta.");
    const account = (await listMetaAccounts(client)).find(
      (a) => a.id === id.data,
    );
    return account
      ? await connect(p, "meta", account)
      : no("Full House no tiene acceso a esa cuenta.");
  } catch (err) {
    return failed(err);
  }
}

export async function connectGoogleAccountAction(
  fd: FormData,
): Promise<FormResult> {
  const p = await open(fd);
  if (!p) return no(ONLY_US);
  if (p.is_demo) return no("Un alojamiento de demostración no se conecta.");
  if (adsMode("google") !== "live")
    return no("La lectura de Google Ads está en modo simulado.");
  const db = await createServiceReader();
  const { data } = await db
    .from("integrations")
    .select("external_ids")
    .eq("property_id", p.id)
    .eq("provider", "google_ads")
    .maybeSingle();
  const { customer_id } = GoogleIds.parse(data?.external_ids ?? {});
  if (!customer_id) return no("Primero guardá el número de cuenta del hotel.");
  try {
    return await connect(
      p,
      "google",
      await googleAccount(await googleAdsClient(db), customer_id),
    );
  } catch (err) {
    return failed(err);
  }
}

/** Deja de bajar números. Lo que ya se bajó queda guardado. */
export async function disconnectAccountAction(
  fd: FormData,
): Promise<FormResult> {
  const p = await open(fd);
  const id = z.uuid().safeParse(fd.get("id"));
  if (!p || !id.success) return no(ONLY_US);
  const { data, error } = await (
    await createServiceReader()
  )
    .from("ad_accounts")
    .update({ status: "disconnected" })
    .eq("id", id.data)
    .eq("property_id", p.id)
    .select("id");
  revalidatePath("/integraciones");
  revalidatePath("/pauta");
  return error || !data.length
    ? no(FAILED)
    : { ok: true, message: "Desconectada." };
}
