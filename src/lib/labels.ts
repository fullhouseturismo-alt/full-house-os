// Nombres en castellano para los valores guardados en inglés en la base.
import type { Database } from "@/lib/supabase/database.types";

type Enums = Database["public"]["Enums"];

export const RESERVATION_STATUS: Record<Enums["reservation_status"], string> = {
  tentative: "Sin seña",
  confirmed: "Confirmada",
  checked_in: "Alojado",
  checked_out: "Se fue",
  cancelled: "Cancelada",
  no_show: "No vino",
};

export const BOOKING_CHANNEL: Record<Enums["booking_channel"], string> = {
  direct_whatsapp: "WhatsApp",
  direct_web: "Web propia",
  direct_phone: "Teléfono",
  direct_instagram: "Instagram",
  direct_email: "Email",
  booking: "Booking",
  airbnb: "Airbnb",
  expedia: "Expedia",
  despegar: "Despegar",
  google: "Google",
  agoda: "Agoda",
  hostelworld: "Hostelworld",
  agency: "Agencia",
  walk_in: "Pasó por la puerta",
  other: "Otro",
};

export const CONVERSATION_CHANNEL: Record<Enums["channel"], string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  webchat: "Chat web",
  email: "Email",
  phone: "Teléfono",
};

export const SENDER: Record<Enums["sender_type"], string> = {
  guest: "Huésped",
  ai: "Asistente IA",
  human: "Equipo",
  system: "Sistema",
};

export const OPPORTUNITY_STAGE: Record<Enums["opportunity_stage"], string> = {
  new: "Nueva",
  qualified: "Calificada",
  quoted: "Cotizada",
  deposit_pending: "Esperando seña",
  confirmed: "Reservó",
  lost: "Perdida",
};

export const isDirectChannel = (c: Enums["booking_channel"]) =>
  c.startsWith("direct_");
