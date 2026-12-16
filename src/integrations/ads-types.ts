// Formato común de pauta: cada plataforma entrega esto y la bajada lo guarda igual para todas.
export type AdLevel = "ad" | "adset" | "campaign";

export type AdStructure = {
  campaigns: {
    id: string;
    name: string;
    objective: string | null;
    status: string | null;
  }[];
  adsets: {
    id: string;
    campaignId: string;
    name: string;
    status: string | null;
    dailyBudgetCents: number | null;
  }[];
  ads: {
    id: string;
    adsetId: string;
    name: string;
    status: string | null;
    previewUrl: string | null;
  }[];
};

export type AdInsight = {
  level: AdLevel;
  externalId: string;
  date: string;
  spendCents: number;
  impressions: number;
  reach: number;
  frequency: number;
  clicks: number;
  outboundClicks: number;
  video3s: number;
  thruplays: number;
  conversations: number;
  conversions: number;
  conversionValueCents: number;
  raw: unknown;
};

export type AdReach = {
  level: AdLevel;
  externalId: string;
  impressions: number;
  reach: number;
};

export type AdAccountInfo = {
  id: string;
  name: string;
  currency: string;
  timezone: string;
};

export class AdsApiError extends Error {
  constructor(
    message: string,
    /** `throttled` y `server` se arreglan solos; `auth` y `request` necesitan que alguien haga algo. */
    readonly kind: "throttled" | "server" | "auth" | "request",
  ) {
    super(message);
    this.name = "AdsApiError";
  }
}

/** "1234.56" a centavos enteros. */
export const toCents = (v: unknown) => Math.round(Number(v ?? 0) * 100) || 0;
export const toInt = (v: unknown) => Math.round(Number(v ?? 0)) || 0;
