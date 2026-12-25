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

/** Cómo le llega al huésped un mensaje del motor de contacto. */
export const CONTACT_CHANNEL: Record<Enums["contact_channel"], string> = {
  whatsapp_session: "WhatsApp en la charla",
  email: "Email",
  whatsapp_invite: "Invitación a escribir",
  retargeting: "Anuncio en Meta",
  whatsapp_template_marketing: "Plantilla de marketing",
  whatsapp_template_utility: "Plantilla de servicio",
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
  quote_followup_sent: "Le mandamos un seguimiento de la cotización",
  quote_followup_cancelled: "Se canceló un seguimiento de la cotización",
  quote_expired: "Venció la cotización sin seña",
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
  journey_step_sent: "Mensaje del viaje enviado",
  journey_step_skipped: "Mensaje del viaje salteado",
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

/** Modos del vendedor IA. */
export const BOT_MODE: Record<
  "off" | "shadow" | "copilot" | "autopilot",
  string
> = {
  off: "Apagado",
  shadow: "Sombra (todo queda en borrador)",
  copilot: "Copiloto (manda lo simple)",
  autopilot: "Piloto automático",
};

/** Políticas del alojamiento, en el orden en que se cargan. */
export const POLICY_TOPICS = {
  checkin: {
    label: "Ingreso",
    hint: "Horario de check-in y cómo se retiran las llaves",
  },
  checkout: { label: "Salida", hint: "Horario de check-out y salida tardía" },
  deposit: {
    label: "Seña",
    hint: "Porcentaje, medios de pago y cuándo se paga el saldo",
  },
  cancellation: { label: "Cancelación", hint: "Plazos y qué se devuelve" },
  children: {
    label: "Chicos",
    hint: "Desde qué edad pagan, cunas, camas extra",
  },
  pets: {
    label: "Mascotas",
    hint: "Si se aceptan, cuáles y con qué condiciones",
  },
  smoking: { label: "Fumar", hint: "Dónde se puede y dónde no" },
  parking: {
    label: "Estacionamiento",
    hint: "Si hay, si es techado, si tiene costo",
  },
  age: {
    label: "Edad mínima",
    hint: "Desde qué edad se puede reservar o alojarse sin un adulto",
  },
  invoice: {
    label: "Factura",
    hint: "Si hacen factura A o B y qué datos hacen falta",
  },
  installments: {
    label: "Cuotas",
    hint: "Con qué tarjetas, cuántas y si tienen recargo",
  },
  other: {
    label: "Otras",
    hint: "Ruidos, visitas, eventos, lo que haga falta",
  },
} as const;

/** Medios de pago que pueden tener un precio distinto (payment_price_rules). */
export const PAYMENT_PRICE_METHODS = {
  cash: "Efectivo",
  transfer: "Transferencia",
  debit: "Tarjeta de débito",
  credit: "Tarjeta de crédito",
  mercadopago: "Mercado Pago",
} as const;

/** Palancas de venta sin bajar el precio (regla 2 del vendedor). */
export const LEVER_LABELS: Record<
  "package" | "theme" | "scarcity" | "bonus" | "risk_reducer",
  { label: string; hint: string }
> = {
  package: {
    label: "Paquetes",
    hint: "Ejemplo: 3 noches con desayuno y cabalgata",
  },
  theme: {
    label: "Nombre o temática",
    hint: "Ejemplo: Escapada romántica de invierno",
  },
  scarcity: {
    label: "Escasez real",
    hint: "Solo si es cierto. Ejemplo: en enero quedan pocas cabañas familiares",
  },
  bonus: {
    label: "Bonus",
    hint: "Algo de bajo costo y mucho valor. Ejemplo: tabla de fiambres de bienvenida",
  },
  risk_reducer: {
    label: "Reductores de riesgo",
    hint: "Ejemplo: cambio de fecha sin cargo hasta 7 días antes",
  },
};
