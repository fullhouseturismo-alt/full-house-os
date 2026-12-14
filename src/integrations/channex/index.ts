// Punto de entrada de Channex: elige simulado, staging o producción según CHANNEX_MODE.
//   mock: servidor en memoria (no sale nada a la red).
//   test: staging (CHANNEX_BASE_URL tiene que ser staging) con CHANNEX_API_KEY.
//   live: producción, solo si CHANNEX_CERTIFIED=true (certificación aprobada por Channex).
// Channex marca blanca usa una sola clave para toda la cuenta de Full House: cada hotel es una
// propiedad dentro de esa cuenta, así que no hay token por hotel que guardar en Vault.
import { ChannexClient, type ClientOptions } from "./client";
import { sharedMockServer } from "./mock";
import { ChannexError } from "./types";

export type ChannexMode = "mock" | "test" | "live";

export const STAGING_URL = "https://staging.channex.io";
export const PRODUCTION_URL = "https://app.channex.io";

export function channexMode(): ChannexMode {
  const m = process.env.CHANNEX_MODE;
  return m === "test" || m === "live" ? m : "mock";
}

export type ChannexApi = { mode: ChannexMode; client: ChannexClient };

/** Cliente según el modo. `opts.fetch` reemplaza la red (tests). */
export function channexApi(opts: ClientOptions = {}): ChannexApi {
  const mode = channexMode();
  if (mode === "mock")
    return {
      mode,
      client: new ChannexClient("mock", "https://channex.mock", {
        ...opts,
        fetch: opts.fetch ?? sharedMockServer().fetch,
      }),
    };
  const key = process.env.CHANNEX_API_KEY ?? "";
  if (!key) throw new ChannexError("Falta CHANNEX_API_KEY");
  if (mode === "test") {
    const base = (process.env.CHANNEX_BASE_URL || STAGING_URL).replace(
      /\/$/,
      "",
    );
    if (!/staging/.test(base))
      throw new ChannexError("CHANNEX_MODE=test solo puede apuntar a staging");
    return { mode, client: new ChannexClient(key, base, opts) };
  }
  if (process.env.CHANNEX_CERTIFIED !== "true")
    throw new ChannexError(
      "Channex en producción necesita la certificación aprobada (CHANNEX_CERTIFIED=true)",
    );
  const base = (process.env.CHANNEX_BASE_URL || PRODUCTION_URL).replace(
    /\/$/,
    "",
  );
  return { mode, client: new ChannexClient(key, base, opts) };
}

export { ChannexClient } from "./client";
export { ChannexError } from "./types";
