-- Día 6: el vendedor, medido. Correcciones del equipo a los borradores, preguntas que el bot
-- no supo responder, seguimientos de cotizaciones sin seña, sugerencias para aprobar
-- (importador de conocimiento y revisión semanal) y datos que la IA extrae de cada charla.

-- ---------- Correcciones: versión del bot contra la versión final de la persona ----------
create table public.ai_corrections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  draft_text text not null,
  final_text text,
  kind text not null default 'edited' check (kind in ('edited', 'rejected')),
  corrected_by uuid references auth.users (id) on delete set null,
  reason text,
  prompt_version text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_corrections_property_idx on public.ai_corrections (property_id, created_at desc);

-- ---------- Lo que el bot no supo ----------
create table public.bot_unknown_questions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  message_id uuid references public.messages (id) on delete set null,
  question text not null,
  topic text,
  status text not null default 'open' check (status in ('open', 'answered', 'dismissed')),
  times_asked int not null default 1 check (times_asked >= 1),
  knowledge_item_id uuid references public.knowledge_items (id) on delete set null,
  answered_by uuid references auth.users (id) on delete set null,
  answered_at timestamptz,
  last_asked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bot_unknown_questions_open_idx on public.bot_unknown_questions (property_id, status, last_asked_at desc);

-- ---------- Seguimientos de cotizaciones sin seña (24 h, 72 h, 7 días) ----------
create table public.quote_followups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  opportunity_id uuid references public.opportunities (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  guest_id uuid references public.guests (id) on delete set null,
  step text not null check (step in ('24h', '72h', '7d')),
  due_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sent', 'cancelled', 'skipped', 'failed')),
  channel public.contact_channel,
  cancel_reason text check (cancel_reason is null or cancel_reason in ('guest_replied', 'paid', 'opted_out', 'quote_expired', 'lost', 'human_took_over', 'manual')),
  skip_reason text,
  body text,
  message_id uuid references public.messages (id) on delete set null,
  contact_log_id uuid references public.contact_log (id) on delete set null,
  sent_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (quote_id, step)
);
create index quote_followups_due_idx on public.quote_followups (due_at) where status = 'scheduled';
create index quote_followups_conversation_idx on public.quote_followups (conversation_id) where status = 'scheduled';

-- ---------- Sugerencias para aprobar punto por punto ----------
-- Salen del importador de conocimiento (web, PDF, texto) y de la revisión semanal de
-- correcciones. Nada se aplica solo: una persona aprueba o descarta.
create table public.bot_suggestions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  source text not null check (source in ('import_web', 'import_pdf', 'import_text', 'weekly_review')),
  source_ref text,
  kind text not null check (kind in ('knowledge', 'policy', 'instruction')),
  topic text,
  title text,
  content text not null,
  rationale text,
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected')),
  applied_ref uuid,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index bot_suggestions_pending_idx on public.bot_suggestions (property_id, status, created_at desc);

select private.org_table('ai_corrections', 'business', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
select private.org_table('bot_unknown_questions', 'business', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
select private.org_table('quote_followups', 'business', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
select private.org_table('bot_suggestions', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);

-- ---------- Columnas nuevas ----------
alter table public.quotes
  add column paid_at timestamptz,
  add column expired_at timestamptz;
create index quotes_open_idx on public.quotes (property_id, status, valid_until);

alter table public.opportunities
  add column objections text[] not null default '{}',
  add column score_reasons jsonb not null default '[]'::jsonb,
  add column extracted_at timestamptz;

alter table public.conversations
  add column extracted_at timestamptz,
  add column extracted_message_id uuid;

-- ---------- Eventos nuevos ----------
alter table public.events drop constraint events_name_check;
alter table public.events add constraint events_name_check check (name in (
  'page_view', 'booking_engine_view', 'booking_started', 'booking_abandoned', 'whatsapp_click', 'form_submit',
  'conversation_started', 'message_received', 'message_sent', 'audio_transcribed', 'handoff_requested',
  'manager_notified', 'objection_logged', 'bot_unanswered',
  'lead_qualified', 'quote_sent', 'payment_link_sent', 'deposit_paid', 'reservation_confirmed', 'reservation_modified',
  'reservation_cancelled', 'ota_reservation_received', 'opportunity_lost',
  'quote_followup_sent', 'quote_followup_cancelled', 'quote_expired',
  'pre_arrival_sent', 'checkin_online_completed', 'checked_in', 'request_created', 'task_completed', 'offer_shown',
  'offer_accepted', 'order_placed', 'pulse_answered', 'folio_charge', 'invoice_issued', 'checked_out',
  'nps_answered', 'review_requested', 'review_posted', 'rebooked',
  'contact_scheduled', 'contact_rejected', 'email_sent', 'email_opened', 'email_clicked', 'email_bounced', 'email_unsubscribed',
  'overbooking_alert', 'channel_sync_failed', 'cash_session_closed', 'daily_close_done',
  'opt_in_granted', 'opt_out'
));
