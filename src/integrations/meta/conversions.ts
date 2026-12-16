// Meta Conversions API: eventos de la web (mismo event_id que el píxel) y de charlas de WhatsApp que
// empezaron en un anuncio (ctwa_clid). Graph API: META_GRAPH_VERSION. Documentación leída el 16/12/2026.
import type { SendOutcome, SendRequest } from "@/domain/conversions/dispatch";
import { MAPPING } from "@/domain/conversions/mapping";
import {
  ageDays,
  isTransient,
  NO_MATCH,
  postJson,
  rejected,
  skipped,
  type FetchLike,
} from "../conversion-http";

export type MetaConfig = {
  datasetId: string;
  token: string;
  /** Con código, el evento aparece en "Probar eventos". */
  testEventCode?: string;
  /** Solo para mensajería: cuenta de WhatsApp Business y su conjunto de datos. */
  wabaId?: string;
  messagingDatasetId?: string;
};

/** Meta rechaza eventos de más de 7 días. */
const MAX_DAYS = 7;

const clean = (o: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(o).filter(
      ([, v]) =>
        v !== null && v !== undefined && !(Array.isArray(v) && !v.length),
    ),
  );

export function buildMetaEvent(
  {
    row,
    payload: p,
    context: c,
  }: Pick<SendRequest, "payload" | "context"> & {
    row: Pick<SendRequest["row"], "kind">;
  },
  wabaId?: string,
): (Record<string, unknown> & { user_data: Record<string, unknown> }) | null {
  const common = {
    event_time: Math.floor(Date.parse(p.event_time) / 1000),
    event_id: p.event_id,
    ...(p.value_cents !== null && {
      custom_data: { value: p.value_cents / 100, currency: p.currency },
    }),
  };
  if (row.kind === "meta_capi_messaging") {
    const name = MAPPING[p.event].metaMessaging;
    if (!name || !c.clicks.ctwa_clid || !wabaId) return null;
    return {
      ...common,
      event_name: name,
      action_source: "business_messaging",
      messaging_channel: "whatsapp",
      user_data: {
        whatsapp_business_account_id: wabaId,
        ctwa_clid: c.clicks.ctwa_clid,
      },
    };
  }
  // "website" exige navegador y página: solo lo que se hizo en la web de reservas. Una charla es "chat".
  const website = c.fromWeb && Boolean(c.userAgent && c.pageUrl);
  const user = clean({
    em: c.hashed.meta.em,
    ph: c.hashed.meta.ph,
    fbc: c.clicks.fbc,
    fbp: c.clicks.fbp,
  });
  if (!Object.keys(user).length) return null;
  return {
    ...common,
    event_name: MAPPING[p.event].metaWeb,
    action_source: website ? "website" : "chat",
    // Sin lo que viene después del "?": ahí viajan el ID del clic y las fechas buscadas.
    ...(website && { event_source_url: c.pageUrl!.split(/[?#]/)[0] }),
    user_data: {
      ...user,
      ...clean({
        country: c.countryHash ? [c.countryHash] : null,
        external_id: c.externalId ? [c.externalId] : null,
        client_ip_address: website ? c.ip : null,
        client_user_agent: website ? c.userAgent : null,
      }),
    },
  };
}

export async function sendMetaConversion(
  r: SendRequest,
  cfg: MetaConfig,
  doFetch: FetchLike,
): Promise<SendOutcome> {
  if (ageDays(r.payload.event_time, r.now) > MAX_DAYS)
    return skipped("Pasaron más de 7 días: Meta ya no la acepta");
  const messaging = r.row.kind === "meta_capi_messaging";
  const datasetId = messaging ? cfg.messagingDatasetId : cfg.datasetId;
  if (!datasetId || (messaging && !cfg.wabaId))
    return skipped("Falta el conjunto de datos de WhatsApp");
  const event = buildMetaEvent(r, cfg.wabaId);
  if (!event) return skipped(NO_MATCH);
  const version = process.env.META_GRAPH_VERSION || "v25.0";
  const res = await postJson(
    doFetch,
    `https://graph.facebook.com/${version}/${datasetId}/events`,
    {
      data: [event],
      ...(cfg.testEventCode && { test_event_code: cfg.testEventCode }),
    },
    { Authorization: `Bearer ${cfg.token}` },
  );
  const e = (
    res.body as {
      error?: {
        message?: string;
        error_user_msg?: string;
        code?: number;
        is_transient?: boolean;
      };
    } | null
  )?.error;
  if (res.status < 300 && !e)
    return { status: "sent", simulated: false, response: res.body };
  // 190: token vencido o sin permiso. No se arregla reintentando.
  return rejected(
    e?.code === 190
      ? "El token de Meta no sirve o venció"
      : (e?.error_user_msg ?? e?.message ?? `Meta respondió ${res.status}`),
    e?.is_transient === true || isTransient(res.status),
    res.body,
  );
}
