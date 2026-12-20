// Presión de contacto (docs/MOTOR-CONTACTO.md): suma los contactos de marketing de los últimos 30
// días ponderados por canal (WhatsApp pesa más que email, un anuncio pesa poco), con doble peso los
// de los últimos 7 días, y resta las respuestas. Si supera el umbral del hotel, el motor espera.
// Misma cuenta que la vista analytics.v_contact_pressure.
import type { ContactChannel } from "./decide";

export const CHANNEL_WEIGHT: Record<ContactChannel, number> = {
  whatsapp_template_marketing: 3,
  whatsapp_invite: 2,
  whatsapp_session: 1.5,
  email: 1,
  retargeting: 0.5,
  whatsapp_template_utility: 1,
};

const DAY_MS = 86_400_000;

export type PressureRow = {
  channel: ContactChannel | null;
  purpose: string;
  decision: string;
  send_at: string | null;
  created_at: string;
  outcome: string | null;
};

export function contactPressure(
  rows: readonly PressureRow[],
  now: Date,
): number {
  const week = now.getTime() - 7 * DAY_MS;
  const month = now.getTime() - 30 * DAY_MS;
  let score = 0;
  for (const r of rows) {
    if (r.decision !== "sent" || r.purpose !== "marketing") continue;
    const at = new Date(r.send_at ?? r.created_at).getTime();
    if (at < month || at > now.getTime()) continue;
    const weight = r.channel ? CHANNEL_WEIGHT[r.channel] : 1;
    score += weight * (at >= week ? 2 : 1);
    if (r.outcome === "replied" || r.outcome === "booked") score -= 2;
  }
  return Math.round(Math.max(0, score) * 100) / 100;
}
