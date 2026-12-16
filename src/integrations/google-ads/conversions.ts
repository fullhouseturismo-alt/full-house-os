// Conversiones hacia Google Ads por la Data Manager API (v1 events:ingest). Desde el 15/6/2026 Google no
// deja usar uploadClickConversions en integraciones nuevas. Documentación leída el 16/12/2026.
// Manda el ID del clic y, además, email y teléfono cifrados (conversiones mejoradas).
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

export type GoogleConfig = {
  accessToken: string;
  /** Cuenta administradora de Full House. */
  managerId: string;
  /** Cuenta del hotel, dueña de la acción de conversión. */
  customerId: string;
  actions: { lead: string; deposit: string };
};

export const GOOGLE_INGEST_URL =
  "https://datamanager.googleapis.com/v1/events:ingest";
/** Un clic de Google se puede atribuir hasta 90 días después. */
const MAX_DAYS = 90;

const account = (accountId: string) => ({
  accountType: "GOOGLE_ADS",
  accountId,
});

export function buildGoogleBody(
  { payload: p, context: c }: Pick<SendRequest, "payload" | "context">,
  cfg: Omit<GoogleConfig, "accessToken">,
) {
  const which = MAPPING[p.event].google;
  if (!which) return null;
  const ids = Object.fromEntries(
    (["gclid", "gbraid", "wbraid"] as const).flatMap((k) =>
      c.clicks[k] ? [[k, c.clicks[k]]] : [],
    ),
  );
  const users = [
    ...c.hashed.google.em.map((emailAddress) => ({ emailAddress })),
    ...c.hashed.google.ph.map((phoneNumber) => ({ phoneNumber })),
  ];
  if (!Object.keys(ids).length && !users.length) return null;
  return {
    destinations: [
      {
        loginAccount: account(cfg.managerId),
        operatingAccount: account(cfg.customerId),
        productDestinationId: cfg.actions[which],
      },
    ],
    events: [
      {
        eventTimestamp: p.event_time,
        transactionId: p.event_id,
        eventSource: c.fromWeb ? "WEB" : "MESSAGE",
        ...(Object.keys(ids).length && { adIdentifiers: ids }),
        ...(users.length && { userData: { userIdentifiers: users } }),
        ...(p.value_cents !== null && {
          conversionValue: p.value_cents / 100,
          currency: p.currency,
        }),
      },
    ],
    encoding: "HEX",
  };
}

export async function sendGoogleConversion(
  r: SendRequest,
  cfg: GoogleConfig,
  doFetch: FetchLike,
): Promise<SendOutcome> {
  if (ageDays(r.payload.event_time, r.now) > MAX_DAYS)
    return skipped("Pasaron más de 90 días: Google ya no la acepta");
  const body = buildGoogleBody(r, cfg);
  if (!body) return skipped(NO_MATCH);
  const res = await postJson(doFetch, GOOGLE_INGEST_URL, body, {
    Authorization: `Bearer ${cfg.accessToken}`,
  });
  if (res.status < 300)
    return { status: "sent", simulated: false, response: res.body };
  const message = (res.body as { error?: { message?: string } } | null)?.error
    ?.message;
  return rejected(
    message ?? `Google respondió ${res.status}`,
    isTransient(res.status),
    res.body,
  );
}
