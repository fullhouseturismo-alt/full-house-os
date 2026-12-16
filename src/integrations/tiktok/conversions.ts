// TikTok Events API 2.0 (v1.3 event/track). El portal de desarrolladores no se puede leer sin navegador:
// nombres de evento y deduplicación salen del centro de ayuda de TikTok, y la dirección y el código de
// píxel, de conectores que la usan (16/12/2026). Confirmar el formato con la primera cuenta real.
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

export type TikTokConfig = { pixelCode: string; token: string };

export const TIKTOK_EVENTS_URL =
  "https://business-api.tiktok.com/open_api/v1.3/event/track/";
const MAX_DAYS = 7;

export function buildTikTokEvent({
  payload: p,
  context: c,
}: Pick<SendRequest, "payload" | "context">) {
  const user = Object.fromEntries(
    Object.entries({
      ttclid: c.clicks.ttclid,
      ttp: c.clicks.ttp,
      email: c.hashed.tiktok.em[0],
      phone: c.hashed.tiktok.ph[0],
    }).filter(([, v]) => v),
  );
  if (!Object.keys(user).length) return null;
  return {
    event: MAPPING[p.event].tiktok,
    event_time: Math.floor(Date.parse(p.event_time) / 1000),
    event_id: p.event_id,
    user: {
      ...user,
      ...(c.externalId && { external_id: c.externalId }),
      ...(c.fromWeb && c.ip && { ip: c.ip }),
      ...(c.fromWeb && c.userAgent && { user_agent: c.userAgent }),
    },
    ...(c.fromWeb &&
      c.pageUrl && { page: { url: c.pageUrl.split(/[?#]/)[0] } }),
    ...(p.value_cents !== null && {
      properties: { value: p.value_cents / 100, currency: p.currency },
    }),
  };
}

export async function sendTikTokConversion(
  r: SendRequest,
  cfg: TikTokConfig,
  doFetch: FetchLike,
): Promise<SendOutcome> {
  if (ageDays(r.payload.event_time, r.now) > MAX_DAYS)
    return skipped("Pasaron más de 7 días: TikTok ya no la acepta");
  const event = buildTikTokEvent(r);
  if (!event) return skipped(NO_MATCH);
  const res = await postJson(
    doFetch,
    TIKTOK_EVENTS_URL,
    { event_source: "web", event_source_id: cfg.pixelCode, data: [event] },
    { "Access-Token": cfg.token },
  );
  // TikTok contesta 200 también cuando rechaza: el código va adentro (0 = aceptado).
  const b = res.body as { code?: number; message?: string } | null;
  if (res.status < 300 && b?.code === 0)
    return { status: "sent", simulated: false, response: res.body };
  return rejected(
    b?.message || `TikTok respondió ${res.status}`,
    b?.code === 40100 || (b?.code ?? 0) >= 50000 || isTransient(res.status),
    res.body,
  );
}
