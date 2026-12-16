// Elige con qué cuenta sale cada conversión y en qué modo. Reglas:
// - Demo y pagos de prueba: nunca tocan una cuenta de un hotel. Van al píxel de prueba de Full House
//   si están cargadas sus tres claves (META_PIXEL_ID, META_CAPI_TOKEN, META_CAPI_TEST_EVENT_CODE) y,
//   si no, quedan simuladas.
// - Alojamientos reales: salen solo con el modo en "live" y la cuenta conectada.
import * as Sentry from "@sentry/nextjs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { bookingEngineSettings } from "@/domain/booking-engine/settings";
import type {
  ConversionPorts,
  DeadConversion,
  SendOutcome,
  SendRequest,
} from "@/domain/conversions/dispatch";
import type { Platform } from "@/domain/conversions/mapping";
import {
  GoogleIds,
  GoogleManagerIds,
  MetaIds,
} from "@/domain/conversions/settings";
import type { Database } from "@/lib/supabase/database.types";
import { strictReads } from "@/lib/supabase/strict-reads";
import { skipped, type FetchLike } from "./conversion-http";
import { sendGa4Conversion } from "./ga4/conversions";
import {
  sendGoogleConversion,
  type GoogleConfig,
} from "./google-ads/conversions";
import {
  googleAccessToken,
  GoogleAuthError,
  googleClient,
} from "./google-ads/oauth";
import { sendMetaConversion, type MetaConfig } from "./meta/conversions";
import { sendTikTokConversion } from "./tiktok/conversions";

type Db = SupabaseClient<Database>;

const MODE_VAR: Record<Platform, string> = {
  meta: "META_CAPI_MODE",
  google: "GOOGLE_ADS_MODE",
  tiktok: "TIKTOK_EVENTS_MODE",
  ga4: "GA4_MODE",
};
export const conversionMode = (p: Platform): "live" | "mock" =>
  process.env[MODE_VAR[p]] === "live" ? "live" : "mock";

/** Píxel de prueba de Full House: el único lugar real al que llega la demo. */
export function metaTestConfig(): MetaConfig | null {
  const datasetId = process.env.META_PIXEL_ID;
  const token = process.env.META_CAPI_TOKEN;
  const testEventCode = process.env.META_CAPI_TEST_EVENT_CODE;
  return datasetId && token && testEventCode
    ? { datasetId, token, testEventCode }
    : null;
}

/** Aviso de una conversión que no salió. Sin datos de huéspedes: plataforma, motivo e ids internos. */
export function alertDead(d: DeadConversion) {
  Sentry.captureMessage(`Conversión sin salir hacia ${d.platform}`, {
    level: "error",
    tags: { area: "conversiones", plataforma: d.platform },
    extra: { outboxId: d.id, propertyId: d.propertyId, motivo: d.error },
    fingerprint: ["conversiones", d.platform, d.propertyId],
  });
}

const simulated = (why: string): SendOutcome => ({
  status: "sent",
  simulated: true,
  response: { simulated: true, why },
});
const TEST = "Alojamiento de demostración o pago de prueba";

async function loadProperty(db: Db, propertyId: string) {
  const [property, integrations] = await Promise.all([
    db.from("properties").select("settings").eq("id", propertyId).single(),
    db
      .from("integrations")
      .select("provider, external_ids, secret_id")
      .eq("property_id", propertyId)
      .neq("status", "disconnected"),
  ]);
  return {
    engine: bookingEngineSettings(property.data?.settings),
    find: (provider: string) =>
      integrations.data?.find((i) => i.provider === provider) ?? null,
  };
}

export async function readSecret(db: Db, id: string | null | undefined) {
  if (!id) return null;
  const { data, error } = await db.rpc("read_secret", { p_id: id });
  if (error) throw new Error("No se pudo leer la clave guardada");
  return data || null;
}

/** Cuenta administradora de Full House: su permiso de Google y su número. */
export async function googleManager(raw: Db) {
  const { data } = await strictReads(raw)
    .from("integrations")
    .select(
      "id, secret_id, external_ids, status, last_error, organizations!inner(slug)",
    )
    .eq("provider", "google_ads")
    .is("property_id", null)
    .eq("organizations.slug", "full-house")
    .maybeSingle();
  return {
    integration: data,
    managerId:
      GoogleManagerIds.parse(data?.external_ids ?? {}).login_customer_id ||
      (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID ?? "").replace(/\D/g, ""),
  };
}

type GoogleAccess = Pick<GoogleConfig, "accessToken" | "managerId">;

/** Permiso de Google para este lote, o el motivo por el que no hay. */
export async function googleAccess(
  db: Db,
  doFetch: FetchLike,
): Promise<GoogleAccess | string> {
  const client = googleClient();
  const { integration, managerId } = await googleManager(db);
  if (integration?.status === "error")
    return integration.last_error ?? "Hay que volver a conectar Google";
  const refresh =
    integration?.status === "active"
      ? await readSecret(db, integration.secret_id)
      : null;
  if (!client || !integration || !refresh || !managerId)
    return "Falta conectar la cuenta de Google Ads de Full House";
  try {
    return {
      managerId,
      accessToken: await googleAccessToken(refresh, client, doFetch),
    };
  } catch (err) {
    if (!(err instanceof GoogleAuthError) || !err.reconnect) throw err;
    await db
      .from("integrations")
      .update({ status: "error", last_error: err.message })
      .eq("id", integration.id);
    Sentry.captureMessage("Google pide volver a conectar la cuenta", "error");
    return err.message;
  }
}

/** Adaptadores para un lote: las cuentas y el permiso de Google se leen una sola vez. */
export function conversionPorts(
  raw: Db,
  opts: { fetch?: FetchLike } = {},
): ConversionPorts {
  const db = strictReads(raw);
  const doFetch: FetchLike = opts.fetch ?? ((u, i) => fetch(u, i));
  const cache = new Map<string, ReturnType<typeof loadProperty>>();
  const property = (id: string) => {
    const known = cache.get(id);
    if (known) return known;
    const loading = loadProperty(db, id);
    cache.set(id, loading);
    return loading;
  };
  let google: Promise<GoogleAccess | string> | null = null;

  /** Simulada (no llega a una cuenta real) o null si sigue el camino real. */
  const gate = (platform: Platform, r: SendRequest): SendOutcome | null =>
    r.payload.test
      ? simulated(TEST)
      : conversionMode(platform) === "mock"
        ? simulated("Modo simulado")
        : null;

  return {
    async meta(r) {
      const test = r.payload.test ? metaTestConfig() : null;
      // Una charla de prueba no tiene cuenta de WhatsApp detrás: esa queda simulada.
      if (test && r.row.kind === "meta_capi_web")
        return sendMetaConversion(r, test, doFetch);
      const stop = gate("meta", r);
      if (stop) return stop;
      const { engine, find } = await property(r.propertyId);
      const i = find("meta_ads");
      const token =
        (await readSecret(db, i?.secret_id)) || process.env.META_SYSTEM_USER_TOKEN;
      if (!engine.meta_pixel_id || !token)
        return skipped("Falta conectar Meta");
      const ids = MetaIds.parse(i?.external_ids ?? {});
      const waba = (
        (find("whatsapp")?.external_ids ?? {}) as { waba_id?: unknown }
      ).waba_id;
      return sendMetaConversion(
        r,
        {
          datasetId: engine.meta_pixel_id,
          token,
          testEventCode: ids.test_event_code || undefined,
          messagingDatasetId: ids.messaging_dataset_id || undefined,
          wabaId: typeof waba === "string" ? waba : undefined,
        },
        doFetch,
      );
    },
    async google(r) {
      const stop = gate("google", r);
      if (stop) return stop;
      const { find } = await property(r.propertyId);
      const ids = GoogleIds.parse(find("google_ads")?.external_ids ?? {});
      if (!ids.customer_id || !ids.lead_action_id || !ids.deposit_action_id)
        return skipped("Falta conectar Google Ads");
      const access = await (google ??= googleAccess(db, doFetch));
      if (typeof access === "string") return skipped(access);
      return sendGoogleConversion(
        r,
        {
          ...access,
          customerId: ids.customer_id,
          actions: { lead: ids.lead_action_id, deposit: ids.deposit_action_id },
        },
        doFetch,
      );
    },
    async tiktok(r) {
      const stop = gate("tiktok", r);
      if (stop) return stop;
      const { engine, find } = await property(r.propertyId);
      const token = await readSecret(db, find("tiktok_ads")?.secret_id);
      if (!engine.tiktok_pixel_code || !token)
        return skipped("Falta conectar TikTok");
      return sendTikTokConversion(
        r,
        { pixelCode: engine.tiktok_pixel_code, token },
        doFetch,
      );
    },
    async ga4(r) {
      const stop = gate("ga4", r);
      if (stop) return stop;
      const { engine, find } = await property(r.propertyId);
      const apiSecret = await readSecret(db, find("ga4")?.secret_id);
      if (!engine.ga4_measurement_id || !apiSecret)
        return skipped("Falta conectar GA4");
      return sendGa4Conversion(
        r,
        { measurementId: engine.ga4_measurement_id, apiSecret },
        doFetch,
      );
    },
  };
}
