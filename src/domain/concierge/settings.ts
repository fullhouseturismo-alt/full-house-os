// Información del conserje de cada alojamiento (properties.settings.concierge): wifi, cómo llegar,
// horarios, recomendaciones y qué se puede pedir. La clave del wifi solo se muestra en una estadía
// abierta, nunca en la información general del QR.
import { z } from "zod";

const text = (max: number) => z.string().trim().max(max).catch("").default("");
const url = z
  .url({ protocol: /^https?$/ })
  .max(500)
  .or(z.literal(""))
  .catch("")
  .default("");

/** Lo que se puede pedir. El tipo define quién lo ve: limpieza, mantenimiento o recepción. */
export const REQUESTS = {
  toallas: {
    label: "Toallas limpias",
    type: "housekeeping",
    priority: "normal",
    minutes: 45,
    detail: false,
  },
  blanqueria: {
    label: "Frazada, almohada o sábanas",
    type: "housekeeping",
    priority: "normal",
    minutes: 45,
    detail: false,
  },
  bano: {
    label: "Jabón, shampoo o papel",
    type: "housekeeping",
    priority: "normal",
    minutes: 30,
    detail: false,
  },
  limpieza: {
    label: "Que pasen a limpiar",
    type: "housekeeping",
    priority: "normal",
    minutes: 120,
    detail: false,
  },
  lena: {
    label: "Leña",
    type: "request",
    priority: "normal",
    minutes: 60,
    detail: false,
  },
  arreglo: {
    label: "Algo no anda",
    type: "maintenance",
    priority: "high",
    minutes: 60,
    detail: true,
  },
  otro: {
    label: "Otra cosa",
    type: "request",
    priority: "normal",
    minutes: 60,
    detail: true,
  },
} as const;
export type RequestKey = keyof typeof REQUESTS;
export const REQUEST_KEYS = Object.keys(REQUESTS) as [
  RequestKey,
  ...RequestKey[],
];

const RequestSetting = z.object({
  on: z.boolean().catch(true).default(true),
  minutes: z.number().int().min(5).max(1440).optional().catch(undefined),
});

export const Place = z.object({
  name: z.string().trim().min(1).max(80),
  note: z.string().trim().max(200).catch("").default(""),
  url,
  kids: z.boolean().catch(false).default(false),
});
export type Place = z.infer<typeof Place>;
export const MAX_PLACES = 8;

export const ConciergeSettings = z.object({
  wifi_name: text(80),
  wifi_password: text(80),
  map_url: url,
  directions: text(1000),
  hours: text(1000),
  places: z.array(Place).max(MAX_PLACES).catch([]).default([]),
  requests: z.record(z.string(), RequestSetting).catch({}).default({}),
});
export type ConciergeSettings = z.infer<typeof ConciergeSettings>;

export function conciergeSettings(settings: unknown): ConciergeSettings {
  const raw =
    settings && typeof settings === "object"
      ? (settings as Record<string, unknown>).concierge
      : null;
  return ConciergeSettings.parse(raw && typeof raw === "object" ? raw : {});
}

export type RequestOption = {
  key: RequestKey;
  label: string;
  minutes: number;
  detail: boolean;
  on: boolean;
};

/** Pedidos del alojamiento con su tiempo objetivo. "Otra cosa" no se puede apagar. */
export function requestOptions(s: ConciergeSettings): RequestOption[] {
  return REQUEST_KEYS.map((key) => ({
    key,
    label: REQUESTS[key].label,
    detail: REQUESTS[key].detail,
    minutes: s.requests[key]?.minutes ?? REQUESTS[key].minutes,
    on: key === "otro" || (s.requests[key]?.on ?? true),
  }));
}
