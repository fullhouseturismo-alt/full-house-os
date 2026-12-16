// Permiso de Google (OAuth) de la cuenta administradora de Full House. Se guarda solo el token de
// renovación, en Vault; los tokens de acceso duran una hora y se piden en el momento.
import { z } from "zod";
import type { FetchLike } from "../conversion-http";

/** Conversiones (Data Manager API) y lectura de campañas (Google Ads API, día 12). */
export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/datamanager",
  "https://www.googleapis.com/auth/adwords",
];
const TOKEN_URL = "https://oauth2.googleapis.com/token";

type Client = { id: string; secret: string };

export function googleClient(): Client | null {
  const id = process.env.GOOGLE_ADS_CLIENT_ID;
  const secret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

export class GoogleAuthError extends Error {
  constructor(
    message: string,
    /** Hay que volver a conectar la cuenta: reintentar no sirve. */
    readonly reconnect: boolean,
  ) {
    super(message);
  }
}

export function googleAuthUrl(
  client: Pick<Client, "id">,
  redirectUri: string,
  state: string,
): string {
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
  })}`;
}

const Token = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  scope: z.string().optional(),
});

async function token(
  params: Record<string, string>,
  client: Client,
  doFetch: FetchLike,
) {
  let res: Response;
  try {
    res = await doFetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        ...params,
        client_id: client.id,
        client_secret: client.secret,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GoogleAuthError("Google no respondió", false);
  }
  const body = Token.safeParse(await res.json().catch(() => null));
  if (res.ok && body.success) return body.data;
  if (res.status >= 500 || res.status === 429)
    throw new GoogleAuthError(`Google respondió ${res.status}`, false);
  throw new GoogleAuthError("Google pide volver a conectar la cuenta", true);
}

export async function exchangeGoogleCode(
  code: string,
  redirectUri: string,
  client: Client,
  doFetch: FetchLike = (u, i) => fetch(u, i),
): Promise<string> {
  const t = await token(
    { grant_type: "authorization_code", code, redirect_uri: redirectUri },
    client,
    doFetch,
  );
  const granted = t.scope?.split(" ") ?? [];
  if (!t.refresh_token || !GOOGLE_SCOPES.every((s) => granted.includes(s)))
    throw new GoogleAuthError("Faltó aceptar algún permiso en Google", true);
  return t.refresh_token;
}

export async function googleAccessToken(
  refreshToken: string,
  client: Client,
  doFetch: FetchLike = (u, i) => fetch(u, i),
): Promise<string> {
  const t = await token(
    { grant_type: "refresh_token", refresh_token: refreshToken },
    client,
    doFetch,
  );
  return t.access_token;
}
