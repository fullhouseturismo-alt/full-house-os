// Salud del channel manager, en palabras de un dueño de hotel: cuánto hace del último envío,
// si la conexión anda, qué quiere decir cada error del registro de sincronización y cuántas
// reservas entraron hoy por cada canal. Funciones puras: la pantalla les pasa los datos ya leídos.

export type ChannelProvider = "channex" | "ical" | "pxsol";
export type ConnectionStatus = "pending" | "active" | "error" | "disconnected";
export type SyncKind = "push_delta" | "push_full" | "booking_pull";
export type SyncStatus = "ok" | "partial" | "failed";

export const PROVIDER_LABEL: Record<ChannelProvider, string> = {
  channex: "Channex",
  ical: "iCal",
  pxsol: "Pxsol",
};

export const SYNC_KIND_LABEL: Record<SyncKind, string> = {
  push_delta: "Envío de cambios",
  push_full: "Envío completo",
  booking_pull: "Lectura de reservas",
};

export const CONNECTION_STATUS_LABEL: Record<ConnectionStatus, string> = {
  pending: "Conexión sin terminar",
  active: "Conectado",
  error: "Con error",
  disconnected: "Desconectado",
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "hace 3 min", "hace 2 h", "hace 4 días". Sin fecha: "nunca". */
export function timeAgo(
  at: string | Date | null,
  now: Date = new Date(),
): string {
  if (!at) return "nunca";
  const diff = now.getTime() - new Date(at).getTime();
  if (!Number.isFinite(diff)) return "nunca";
  if (diff < MINUTE) return "recién";
  if (diff < HOUR) return `hace ${Math.floor(diff / MINUTE)} min`;
  if (diff < DAY) return `hace ${Math.floor(diff / HOUR)} h`;
  const days = Math.floor(diff / DAY);
  return days === 1 ? "hace 1 día" : `hace ${days} días`;
}

export type HealthLevel = "ok" | "warning" | "error" | "off";

export type ConnectionHealth = { level: HealthLevel; text: string };

/** Pasado este tiempo sin envíos, algo anda mal: la sincronización completa corre cada noche. */
export const STALE_PUSH_MS = 26 * HOUR;

/** Estado de una conexión para el semáforo de la pantalla. */
export function connectionHealth(
  input: {
    provider: ChannelProvider;
    status: ConnectionStatus;
    lastPushAt: string | null;
    lastPullAt?: string | null;
    lastSyncStatus?: SyncStatus | null;
    lastError?: string | null;
  },
  now: Date = new Date(),
): ConnectionHealth {
  if (input.status === "disconnected")
    return {
      level: "off",
      text: "Desconectado. No se manda ni se recibe nada.",
    };
  if (input.status === "error" || input.lastSyncStatus === "failed")
    return {
      level: "error",
      text: input.lastError
        ? syncErrorText(input.lastError)
        : "El último envío falló. Probá con Sincronizar ahora.",
    };
  if (input.status === "pending")
    return {
      level: "warning",
      text: "Falta terminar la conexión y el mapeo.",
    };
  // iCal solo lee y publica calendarios: su reloj es la última lectura.
  const last =
    input.provider === "ical"
      ? (input.lastPullAt ?? input.lastPushAt)
      : input.lastPushAt;
  if (!last)
    return {
      level: "warning",
      text: "Conectado, pero todavía no se mandó nada.",
    };
  if (now.getTime() - new Date(last).getTime() > STALE_PUSH_MS)
    return {
      level: "warning",
      text: "Hace más de un día que no se sincroniza. Probá con Sincronizar ahora.",
    };
  if (input.lastSyncStatus === "partial")
    return {
      level: "warning",
      text: "El último envío salió a medias: algunas fechas no se actualizaron.",
    };
  return { level: "ok", text: "Funcionando." };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Saca el mensaje técnico de la respuesta guardada en ari_sync_log (texto, {error}, {message}, {errors: [...]}). */
export function extractRawError(response: unknown): string | null {
  if (typeof response === "string") return response || null;
  if (!isRecord(response)) return null;
  for (const key of ["error", "message", "detail", "title"]) {
    const v = response[key];
    if (typeof v === "string" && v) return v;
    if (isRecord(v)) {
      const inner = extractRawError(v);
      if (inner) return inner;
    }
  }
  const errors = response.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    const first: unknown = errors[0];
    if (typeof first === "string") return first;
    const inner = extractRawError(first);
    if (inner) return inner;
  }
  if (isRecord(errors)) {
    const inner = extractRawError(errors);
    if (inner) return inner;
    const firstKey = Object.keys(errors)[0];
    if (firstKey)
      return `${firstKey}: ${String(JSON.stringify(errors[firstKey]))}`;
  }
  if (typeof response.status === "number") return `HTTP ${response.status}`;
  return null;
}

const ERROR_PATTERNS: { test: RegExp; text: string }[] = [
  {
    test: /timeout|timed out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|network/i,
    text: "El channel manager no respondió a tiempo. Se reintenta solo; si sigue, avisá a Full House.",
  },
  {
    test: /\b429\b|rate.?limit|too many/i,
    text: "Mandamos demasiados cambios juntos y el channel manager pidió esperar. Se reintenta solo en unos minutos.",
  },
  {
    test: /\b401\b|\b403\b|unauthori[sz]ed|forbidden|api.?key|invalid token|credential/i,
    text: "El channel manager rechazó la clave de acceso. Full House tiene que revisar la conexión.",
  },
  {
    test: /\b404\b|not.?found|room.?type|rate.?plan|mapping|unmapped/i,
    text: "Hay un tipo de unidad o un plan sin mapear o que ya no existe del otro lado. Revisá la pestaña Mapeo.",
  },
  {
    test: /\b422\b|validation|invalid|unprocessable/i,
    text: "El channel manager no aceptó algunos datos (precio, estadía mínima o fechas). Revisá las tarifas de esas fechas.",
  },
  {
    test: /\b5\d\d\b|server error|unavailable|bad gateway/i,
    text: "El channel manager tuvo una falla de su lado. Se reintenta solo.",
  },
  {
    test: /ical|\.ics|calendar/i,
    text: "No se pudo leer el calendario de la otra plataforma. Revisá que el link siga andando.",
  },
];

/** Traduce un error técnico a una frase que dice qué pasó y cómo seguir. */
export function syncErrorText(raw: string | null | undefined): string {
  if (!raw)
    return "Falló sin detalle. Probá con Sincronizar ahora y, si se repite, avisá a Full House.";
  for (const p of ERROR_PATTERNS) if (p.test.test(raw)) return p.text;
  return "Falló por un motivo que no reconocemos. Probá con Sincronizar ahora y, si se repite, avisá a Full House.";
}

/** Frase para una fila del registro de sincronización. */
export function syncLogText(entry: {
  kind: SyncKind;
  status: SyncStatus;
  items: number;
  response: unknown;
}): string {
  const what = SYNC_KIND_LABEL[entry.kind];
  if (entry.status === "ok")
    return `${what}: ${entry.items === 1 ? "1 dato enviado" : `${entry.items} datos enviados`}.`;
  const reason = syncErrorText(extractRawError(entry.response));
  if (entry.status === "partial") return `${what} a medias. ${reason}`;
  return `${what} falló. ${reason}`;
}

/** Reservas de OTA recibidas hoy, agrupadas por canal, de mayor a menor. */
export function countByChannel<C extends string>(
  rows: { channel: C }[],
): { channel: C; count: number }[] {
  const map = new Map<C, number>();
  for (const r of rows) map.set(r.channel, (map.get(r.channel) ?? 0) + 1);
  return [...map.entries()]
    .map(([channel, count]) => ({ channel, count }))
    .sort((a, b) => b.count - a.count || a.channel.localeCompare(b.channel));
}

/** Canales que son OTA (no venta directa ni agencia). */
export const OTA_CHANNELS = [
  "booking",
  "airbnb",
  "expedia",
  "despegar",
  "google",
  "agoda",
  "hostelworld",
] as const;

export const OVERBOOKING_RESOLUTION_LABEL: Record<string, string> = {
  pending: "Sin resolver",
  relocated: "Reubicado",
  upgraded: "Pasado a una unidad mejor",
  cancelled_by_ota: "Cancelada por la OTA",
  walked: "Derivado a otro alojamiento",
};
