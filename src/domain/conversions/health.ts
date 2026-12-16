// Salud de la señal: arma lo que muestra la pantalla Conversiones a partir de los conteos de la base.
import type { Database } from "@/lib/supabase/database.types";
import {
  PLATFORMS,
  platformOf,
  type ConversionEvent,
  type Platform,
} from "./mapping";

type HealthRow = Pick<
  Database["public"]["Functions"]["conversion_health"]["Returns"][number],
  "kind" | "status" | "simulated" | "total" | "last_sent_at"
>;

export const PLATFORM_LABEL: Record<Platform, string> = {
  meta: "Meta",
  google: "Google Ads",
  tiktok: "TikTok",
  ga4: "Google Analytics",
};

export const EVENT_LABEL: Record<ConversionEvent, string> = {
  lead_qualified: "Consulta calificada",
  quote_sent: "Cotización enviada",
  booking_started: "Reserva empezada",
  deposit_paid: "Seña pagada",
};

export const STATUS_LABEL: Record<
  Database["public"]["Enums"]["outbox_status"],
  string
> = {
  pending: "En cola",
  sent: "Aceptada",
  failed: "Reintentando",
  dead: "Rechazada",
  skipped: "No enviada",
};

export type PlatformHealth = {
  platform: Platform;
  /** Las que llegaron a la plataforma: aceptadas más rechazadas. */
  sent: number;
  accepted: number;
  /** Salieron de la cola sin llegar a una cuenta real. */
  simulated: number;
  rejected: number;
  /** En cola o esperando el próximo intento. */
  waiting: number;
  /** No había cuenta conectada o datos para reconocer a la persona. */
  skipped: number;
  lastSentAt: string | null;
};

export function summarizeHealth(rows: HealthRow[]): PlatformHealth[] {
  return PLATFORMS.map((platform) => {
    const h: PlatformHealth = {
      platform,
      sent: 0,
      accepted: 0,
      simulated: 0,
      rejected: 0,
      waiting: 0,
      skipped: 0,
      lastSentAt: null,
    };
    for (const r of rows) {
      if (platformOf(r.kind) !== platform) continue;
      const n = Number(r.total);
      if (r.status === "sent" && r.simulated) h.simulated += n;
      else if (r.status === "sent") h.accepted += n;
      else if (r.status === "dead") h.rejected += n;
      else if (r.status === "skipped") h.skipped += n;
      else h.waiting += n;
      if (r.last_sent_at && (!h.lastSentAt || r.last_sent_at > h.lastSentAt))
        h.lastSentAt = r.last_sent_at;
    }
    h.sent = h.accepted + h.rejected;
    return h;
  });
}
