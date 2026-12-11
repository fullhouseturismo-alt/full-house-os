-- Eventos nuevos del vendedor IA (día 5): aviso al encargado, objeción registrada y mensaje
-- que el bot no supo responder.
alter table public.events drop constraint events_name_check;
alter table public.events add constraint events_name_check check (name in (
  'page_view', 'booking_engine_view', 'booking_started', 'booking_abandoned', 'whatsapp_click', 'form_submit',
  'conversation_started', 'message_received', 'message_sent', 'audio_transcribed', 'handoff_requested',
  'manager_notified', 'objection_logged', 'bot_unanswered',
  'lead_qualified', 'quote_sent', 'payment_link_sent', 'deposit_paid', 'reservation_confirmed', 'reservation_modified',
  'reservation_cancelled', 'ota_reservation_received', 'opportunity_lost',
  'pre_arrival_sent', 'checkin_online_completed', 'checked_in', 'request_created', 'task_completed', 'offer_shown',
  'offer_accepted', 'order_placed', 'pulse_answered', 'folio_charge', 'invoice_issued', 'checked_out',
  'nps_answered', 'review_requested', 'review_posted', 'rebooked',
  'contact_scheduled', 'contact_rejected', 'email_sent', 'email_opened', 'email_clicked', 'email_bounced', 'email_unsubscribed',
  'overbooking_alert', 'channel_sync_failed', 'cash_session_closed', 'daily_close_done',
  'opt_in_granted', 'opt_out'
));
