// Punto de entrada de iCal: elige entre bajar el calendario de verdad (ICAL_MODE=live, el valor
// por omisión, porque son direcciones públicas sin credenciales) o uno simulado (ICAL_MODE=mock).
import { fetchIcal, type IcalFetchDeps } from "./client";
import { mockFetchIcal } from "./mock";
import type { IcalFetchResult } from "./types";

export type IcalMode = "live" | "mock";

export function icalMode(): IcalMode {
  return process.env.ICAL_MODE === "mock" ? "mock" : "live";
}

export function icalFetcher(
  deps: IcalFetchDeps = {},
): (url: string) => Promise<IcalFetchResult> {
  return icalMode() === "mock" ? mockFetchIcal : (url) => fetchIcal(url, deps);
}

export { fetchIcal, validIcalUrl } from "./client";
export { parseIcal } from "./parser";
export { buildIcal, type ExportEvent } from "./generator";
export { ICAL_ERROR_TEXT, type IcalEvent, type IcalFetchResult } from "./types";
