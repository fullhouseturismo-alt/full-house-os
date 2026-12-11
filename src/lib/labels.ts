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

/** Cómo se lee cada evento en la línea de tiempo de la ficha. */
export const EVENT_LABEL: Record<string, string> = {
  page_view: "Visitó la web",
  booking_engine_view: "Abrió el motor de reservas",
  booking_started: "Empezó una reserva web",
  booking_abandoned: "Dejó una reserva web sin terminar",
  whatsapp_click: "Tocó el botón de WhatsApp",
  form_submit: "Completó un formulario",
  conversation_started: "Empezó una conversación",
  message_received: "Escribió un mensaje",
  message_sent: "Le respondimos",
  audio_transcribed: "Mandó un audio",
  handoff_requested: "Pidió hablar con una persona",
  lead_qualified: "Consulta calificada",
  quote_sent: "Le mandamos una cotización",
  payment_link_sent: "Le mandamos el link de pago",
  deposit_paid: "Pagó la seña",
  reservation_confirmed: "Reserva confirmada",
  reservation_modified: "Cambió la reserva",
  reservation_cancelled: "Canceló la reserva",
  ota_reservation_received: "Reservó por una OTA",
  opportunity_lost: "Consulta perdida",
  pre_arrival_sent: "Le mandamos la info de llegada",
  checkin_online_completed: "Hizo el check-in online",
  checked_in: "Llegó",
  request_created: "Hizo un pedido",
  task_completed: "Se resolvió un pedido",
  offer_shown: "Vio una oferta",
  offer_accepted: "Aceptó una oferta",
  order_placed: "Pidió algo",
  pulse_answered: "Respondió cómo venía la estadía",
  folio_charge: "Cargo a la cuenta",
  invoice_issued: "Se emitió la factura",
  checked_out: "Se fue",
  nps_answered: "Respondió la encuesta",
  review_requested: "Le pedimos una reseña",
  review_posted: "Dejó una reseña",
  rebooked: "Volvió a reservar",
  contact_scheduled: "Contacto programado",
  contact_rejected: "Contacto frenado por el motor",
  email_sent: "Le mandamos un email",
  email_opened: "Abrió un email",
  email_clicked: "Hizo clic en un email",
  email_bounced: "Rebotó un email",
  email_unsubscribed: "Se dio de baja del email",
  opt_in_granted: "Dio permiso de contacto",
  opt_out: "Pidió no recibir más mensajes",
};

export const CONSENT_KIND: Record<string, string> = {
  marketing_email: "Email de propuestas",
  marketing_whatsapp: "WhatsApp de propuestas",
  retargeting: "Anuncios personalizados",
  data_processing: "Uso de datos para su consulta",
};

export const IDENTITY_KIND: Record<string, string> = {
  phone: "Teléfono",
  wa_id: "WhatsApp",
  email: "Email",
  ig_user_id: "Instagram",
  ctwa_clid: "Clic en anuncio a WhatsApp",
  fbclid: "Clic en anuncio de Meta",
  gclid: "Clic en anuncio de Google",
  ttclid: "Clic en anuncio de TikTok",
  fbc: "Cookie de clic de Meta",
  fbp: "Cookie de Meta",
  ga_client_id: "Google Analytics",
  anonymous_id: "Visita a la web",
};

/** Motivos de pérdida sugeridos en el pipeline (se puede escribir otro). */
export const LOST_REASONS = [
  "No respondió después de la cotización",
  "Le pareció caro para su presupuesto",
  "Sin lugar en sus fechas",
  "Eligió otro alojamiento",
  "Cambió de planes",
  "Buscaba otra zona",
] as const;
