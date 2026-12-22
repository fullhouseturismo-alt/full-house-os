// Las vistas que puede leer el copiloto, explicadas para la IA. Si cambia una vista ask_*, se cambia acá.
const VIEWS = `
ask_months: un mes por fila (último año y 3 meses adelante). month (primer día), currency, nights_available, nights_sold, occupancy (0 a 1), adr, revpar, trevpar, room_revenue, extras_revenue, ad_spend, fixed_costs, variable_costs, margin_per_night, break_even_occupancy (0 a 1), break_even_confidence. Es la fuente para facturación, ocupación, ADR y costos por mes. La facturación de un mes es room_revenue + extras_revenue.
ask_days: un día por fila. date, currency, units_available, units_sold, occupancy, adr, revpar, trevpar, room_revenue, extras_revenue, direct_bookings_made y ota_bookings_made (reservas hechas ese día). Para períodos que no son meses enteros, o para fines de semana. La ocupación de varios días es sum(units_sold) / sum(units_available), nunca el promedio.
ask_channels: por mes de llegada y canal. arrival_month, channel, currency, reservations, nights, gross (total vendido), commission, payment_cost (lo que cobra el medio de pago), net (lo que deja), confidence (de la comisión: pedila solo si usás commission o net; una cantidad de reservas o gross siempre es verified). hypothesis quiere decir que el hotel no cargó la comisión de su contrato con ese canal. Es la fuente para "cuánto dejó cada canal".
ask_reservations: una fila por reserva vendida (confirmada, alojada o terminada). arrival, departure, nights, booked_on (día en que se hizo), channel, sale_type (direct, ota, other), segment, unit_type, adults, children, status, currency, room_revenue, extras_revenue, total, commission, commission_avoided (lo que se ahorró por ser directa), net, guest_city, guest_country.
ask_cancellations: reservas canceladas o que no llegaron. arrival, cancelled_on, channel, status (cancelled, no_show), nights, currency, cancel_reason.
ask_extras_by_segment: por mes de llegada y tipo de huésped, solo estadías que ya empezaron. arrival_month, segment, currency, stays, stays_with_extras, nights, extras, room_revenue. Para comparar tipos de huésped usá el gasto por estadía: sum(extras) / sum(stays).
ask_costs: costos de cada mes. month, category, name, kind (fixed, variable), currency, amount, estimated (true si es el del mes anterior, repetido).
ask_cash: caja que viene, una fila por moneda. deposits_held, due_30d, due_60d, due_90d (saldos a cobrar), deposits_30d, deposits_60d, deposits_90d (señas ya cobradas de esas estadías).
ask_pace: por fecha futura (180 días). date, nights_on_books, nights_same_lead_last_year, confidence.
ask_funnel: por mes. month, inquiries (consultas), qualified, quoted (cotizadas), deposits (señas), lost, quote_rate, deposit_rate, money_on_table (cotizaciones vencidas sin seña).
ask_response_times: una fila por conversación. day, channel, inbound_hour, responder (ai, human), seconds (primera respuesta; usá la mediana con percentile_cont(0.5)).
ask_assistant_deposits: señas que cerró el asistente de ventas. paid_on, currency, deposit, reservation_total, confidence (hypothesis: el pago fue una prueba o no tiene comprobante de la plataforma; que la cerró el asistente es seguro siempre).
ask_ads: pauta por anuncio y día. date, platform, campaign_id, campaign_name, adset_name, ad_name, spend, impressions, outbound_clicks, conversations_started.
ask_ad_leads: consultas que trajo la pauta. day, platform, campaign_id, qualified, deposit, revenue_ars, revenue_usd, origin_confidence, deposit_confidence.
ask_offers: ofertas de extras. name, category, shown, accepted, acceptance_rate, revenue, margin.
ask_satisfaction: temas que mencionan los huéspedes, por mes. month, aspect, segment, mentions, avg_sentiment (-2 a 2), positives, negatives.
ask_surveys: respuestas de encuesta. day, pulse_1_to_5, nps_0_to_10 (promotores 9 y 10, detractores 0 a 6).
ask_reviews: reseñas públicas. day, platform, rating (1 a 5).
ask_emails: campañas de email. name, sent_on, sent, delivered, opened, clicked, unsubscribed, open_rate, click_rate.
ask_personas: tipos de huésped. name, description, size, avg_value.
`.trim();

export const VIEW_NAMES = new Set(
  VIEWS.split("\n").map((l) => l.slice(0, l.indexOf(":"))),
);
export const VIEW_GUIDE = VIEWS.split("\n")
  .map((l) => `- analytics.${l}`)
  .join("\n");

/** Cómo se nombra cada fuente en pantalla. */
export const VIEW_LABEL: Record<string, string> = {
  ask_months: "números del mes",
  ask_days: "números por día",
  ask_channels: "canales",
  ask_reservations: "reservas",
  ask_cancellations: "cancelaciones",
  ask_extras_by_segment: "extras por tipo de huésped",
  ask_costs: "costos",
  ask_cash: "caja que viene",
  ask_pace: "ritmo de reservas",
  ask_funnel: "consultas y señas",
  ask_response_times: "tiempos de respuesta",
  ask_assistant_deposits: "señas del asistente",
  ask_ads: "pauta",
  ask_ad_leads: "consultas de la pauta",
  ask_offers: "ofertas",
  ask_satisfaction: "satisfacción",
  ask_surveys: "encuestas",
  ask_reviews: "reseñas",
  ask_emails: "emails",
  ask_personas: "tipos de huésped",
};
