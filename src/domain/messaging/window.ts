// Ventanas de WhatsApp y categoría de cobro de cada mensaje saliente. Lógica pura:
// - ventana de servicio: 24 h desde el último mensaje del huésped; fuera de ella solo plantillas.
// - entrada gratuita: quien llega desde un anuncio de clic a WhatsApp tiene 7 días con todo gratis
//   si el hotel responde dentro de las primeras 24 h.
// - mensajes de servicio: los primeros 1.000 del mes por número son gratis.
import {
  FREE_ENTRY_DAYS,
  SERVICE_WINDOW_HOURS,
  priceTable,
  type PricingCategory,
} from "@/integrations/whatsapp/pricing";

const HOUR = 3_600_000;

export type WindowState = {
  serviceOpen: boolean;
  serviceExpiresAt: Date | null;
  freeEntryOpen: boolean;
};

export type ConversationTimes = {
  lastInboundAt: string | null;
  createdAt: string;
  freeEntryExpiresAt: string | null;
  /** Primera respuesta del hotel, si hubo. */
  firstOutboundAt?: string | null;
};

export function windowState(
  c: ConversationTimes,
  now: Date = new Date(),
): WindowState {
  const serviceExpiresAt = c.lastInboundAt
    ? new Date(
        new Date(c.lastInboundAt).getTime() + SERVICE_WINDOW_HOURS * HOUR,
      )
    : null;
  const serviceOpen = serviceExpiresAt !== null && serviceExpiresAt > now;
  let freeEntryOpen = false;
  if (c.freeEntryExpiresAt && new Date(c.freeEntryExpiresAt) > now) {
    const answerDeadline =
      new Date(c.createdAt).getTime() + SERVICE_WINDOW_HOURS * HOUR;
    const answeredInTime = c.firstOutboundAt
      ? new Date(c.firstOutboundAt).getTime() <= answerDeadline
      : now.getTime() <= answerDeadline;
    freeEntryOpen = answeredInTime;
  }
  return { serviceOpen, serviceExpiresAt, freeEntryOpen };
}

/** Vencimiento de la entrada gratuita cuando el primer mensaje vino de un anuncio. */
export function freeEntryExpiry(startedAt: Date): Date {
  return new Date(startedAt.getTime() + FREE_ENTRY_DAYS * 24 * HOUR);
}

export type OutboundKind =
  { type: "text" } | { type: "template"; category: "utility" | "marketing" };

export type PricingDecision =
  | { ok: true; category: PricingCategory }
  | { ok: false; reason: "window_closed" };

/**
 * Qué categoría paga un mensaje saliente. Texto libre fuera de la ventana no se puede mandar.
 * `serviceUsedThisMonth`: mensajes de servicio ya enviados este mes por ese número.
 */
export function pricingFor(
  kind: OutboundKind,
  state: WindowState,
  serviceUsedThisMonth: number,
  country = "AR",
  now: Date = new Date(),
): PricingDecision {
  if (state.freeEntryOpen) return { ok: true, category: "free_entry" };
  if (kind.type === "template") return { ok: true, category: kind.category };
  if (!state.serviceOpen) return { ok: false, reason: "window_closed" };
  const free = priceTable(country, now).freeServicePerMonth;
  return {
    ok: true,
    category: serviceUsedThisMonth < free ? "free_tier" : "service",
  };
}
