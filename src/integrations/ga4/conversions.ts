// GA4 Measurement Protocol. GA4 contesta "recibido" aunque el evento esté mal armado, así que primero
// pasa por su validador y recién después se envía. Documentación leída el 16/12/2026.
import type { SendOutcome, SendRequest } from "@/domain/conversions/dispatch";
import { MAPPING } from "@/domain/conversions/mapping";
import {
  ageDays,
  isTransient,
  postJson,
  rejected,
  skipped,
  type FetchLike,
} from "../conversion-http";

export type Ga4Config = { measurementId: string; apiSecret: string };

const BASE = "https://www.google-analytics.com";
const MAX_DAYS = 3;

export function buildGa4Body({
  payload: p,
  context: c,
}: Pick<SendRequest, "payload" | "context">) {
  if (!c.clicks.ga) return null;
  const item = c.item ?? { id: "estadia", name: "Estadía" };
  const value = p.value_cents === null ? null : p.value_cents / 100;
  return {
    client_id: c.clicks.ga,
    timestamp_micros: Date.parse(p.event_time) * 1000,
    events: [
      {
        name: MAPPING[p.event].ga4,
        params: {
          engagement_time_msec: 1,
          ...(c.clicks.ga_session && { session_id: c.clicks.ga_session }),
          ...(value !== null && { value, currency: p.currency }),
          ...(p.event === "deposit_paid" && {
            transaction_id: p.quote_id ?? p.event_id,
          }),
          ...(p.event !== "lead_qualified" && {
            items: [
              {
                item_id: item.id,
                item_name: item.name.slice(0, 100),
                quantity: 1,
                ...(value !== null && { price: value }),
              },
            ],
          }),
        },
      },
    ],
  };
}

export async function sendGa4Conversion(
  r: SendRequest,
  cfg: Ga4Config,
  doFetch: FetchLike,
): Promise<SendOutcome> {
  if (ageDays(r.payload.event_time, r.now) > MAX_DAYS)
    return skipped("Pasaron más de 3 días: GA4 ya no la acepta");
  const body = buildGa4Body(r);
  if (!body)
    return skipped("No pasó por la web con GA4: no hay visita para unir");
  const q = new URLSearchParams({
    measurement_id: cfg.measurementId,
    api_secret: cfg.apiSecret,
  });
  const check = await postJson(doFetch, `${BASE}/debug/mp/collect?${q}`, body);
  if (check.status >= 300)
    return rejected(
      `GA4 respondió ${check.status}`,
      isTransient(check.status),
      check.body,
    );
  const problem = (
    check.body as { validationMessages?: { description?: string }[] } | null
  )?.validationMessages?.[0];
  if (problem)
    return rejected(
      problem.description ?? "GA4 rechazó el evento",
      false,
      check.body,
    );
  const res = await postJson(doFetch, `${BASE}/mp/collect?${q}`, body);
  return res.status < 300
    ? { status: "sent", simulated: false, response: { status: res.status } }
    : rejected(
        `GA4 respondió ${res.status}`,
        isTransient(res.status),
        res.body,
      );
}
