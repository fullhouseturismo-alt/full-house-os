-- Día 2: channel manager, ofertas y operaciones, automatizaciones, email marketing,
-- motor de contacto y satisfacción.

-- ---------- Channel manager ----------
create table public.channel_connections (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  provider text not null check (provider in ('channex', 'ical', 'pxsol')),
  external_property_id text,
  status text not null default 'pending' check (status in ('pending', 'active', 'error', 'disconnected')),
  connected_at timestamptz,
  certified boolean not null default false,
  last_push_at timestamptz,
  last_pull_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, provider)
);

create table public.channel_mappings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  connection_id uuid not null references public.channel_connections (id) on delete cascade,
  local_kind text not null check (local_kind in ('unit_type', 'rate_plan')),
  local_id uuid not null,
  external_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (connection_id, local_kind, local_id)
);

create table public.ari_sync_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  connection_id uuid references public.channel_connections (id) on delete set null,
  kind text not null check (kind in ('push_delta', 'push_full', 'booking_pull')),
  date_from date,
  date_to date,
  items int not null default 0,
  status text not null check (status in ('ok', 'partial', 'failed')),
  response jsonb,
  duration_ms int,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ari_sync_log_property_idx on public.ari_sync_log (property_id, at desc);

create table public.overbooking_alerts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid references public.reservations (id) on delete set null,
  conflicting_reservation_id uuid references public.reservations (id) on delete set null,
  detected_at timestamptz not null default now(),
  resolution text not null default 'pending' check (resolution in ('relocated', 'upgraded', 'cancelled_by_ota', 'walked', 'pending')),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Ofertas y operaciones ----------
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  description text,
  category public.offer_category not null,
  price_cents bigint not null default 0 check (price_cents >= 0),
  cost_cents bigint not null default 0 check (cost_cents >= 0),
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  image_path text,
  segments text[] not null default '{}',
  windows public.offer_window[] not null default '{}',
  daily_capacity int,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.offer_impressions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  offer_id uuid not null references public.offers (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  "window" public.offer_window not null,
  segment text,
  channel text not null check (channel in ('whatsapp', 'guest_app')),
  shown_at timestamptz not null default now(),
  accepted boolean not null default false,
  accepted_at timestamptz,
  revenue_cents bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offer_impressions_offer_idx on public.offer_impressions (offer_id, shown_at desc);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid references public.reservations (id) on delete set null,
  guest_id uuid references public.guests (id) on delete set null,
  items jsonb not null default '[]'::jsonb,
  total_cents bigint not null default 0,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'delivered', 'cancelled')),
  payment text not null default 'folio' check (payment in ('folio', 'mercadopago')),
  offer_impression_id uuid references public.offer_impressions (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_reservation_idx on public.orders (reservation_id);

create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  type public.task_type not null,
  unit_id uuid references public.units (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  title text not null,
  details text,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  due_at timestamptz,
  assigned_user_id uuid references auth.users (id) on delete set null,
  status public.task_status not null default 'open',
  origin text not null default 'staff' check (origin in ('guest_app', 'message', 'survey', 'staff', 'system')),
  source_ref text,
  completed_at timestamptz,
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tasks_board_idx on public.tasks (property_id, status, due_at);

-- ---------- Automatizaciones ----------
create table public.journeys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  key text not null,
  name text not null,
  trigger jsonb not null default '{}'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, key)
);

create table public.journey_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  journey_id uuid not null references public.journeys (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  opportunity_id uuid references public.opportunities (id) on delete set null,
  current_step int not null default 0,
  status text not null default 'scheduled' check (status in ('scheduled', 'running', 'done', 'cancelled', 'failed')),
  next_run_at timestamptz,
  trigger_run_id text,
  log jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index journey_runs_next_idx on public.journey_runs (status, next_run_at);

-- ---------- Email marketing ----------
create table public.email_domains (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  domain text not null,
  resend_domain_id text,
  spf_ok boolean not null default false,
  dkim_ok boolean not null default false,
  dmarc_ok boolean not null default false,
  verified_at timestamptz,
  from_name text,
  from_email text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, domain)
);

create table public.email_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  blocks jsonb not null default '[]'::jsonb,
  html_cache text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.segments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  definition jsonb not null default '{}'::jsonb,
  size_cached int,
  refreshed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  goal text,
  segment_id uuid references public.segments (id) on delete set null,
  template_id uuid references public.email_templates (id) on delete set null,
  subject text,
  preview_text text,
  content jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft', 'approval', 'scheduled', 'sending', 'sent', 'cancelled')),
  scheduled_at timestamptz,
  sent_at timestamptz,
  source text not null default 'manual' check (source in ('manual', 'gap_fill', 'reactivation')),
  stats jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.email_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid references public.email_campaigns (id) on delete set null,
  guest_id uuid references public.guests (id) on delete set null,
  message_id text,
  kind text not null check (kind in ('sent', 'delivered', 'opened', 'clicked', 'bounced', 'complained', 'unsubscribed')),
  url text,
  at timestamptz not null default now(),
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index email_events_campaign_idx on public.email_events (campaign_id, kind);
create index email_events_guest_idx on public.email_events (guest_id, at desc);

-- ---------- Motor de contacto ----------
create table public.contact_policies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null unique references public.properties (id) on delete cascade,
  weekly_cap int not null default 1,
  monthly_cap int not null default 3,
  whatsapp_marketing_monthly_cap int not null default 1,
  send_from time not null default '10:00',
  send_to time not null default '20:30',
  ev_threshold_multiplier numeric not null default 20,
  silences jsonb not null default '{}'::jsonb,
  channel_costs jsonb not null default '{}'::jsonb,
  approval_mode jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.contact_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  purpose public.contact_purpose not null,
  source text not null,
  priority int not null default 0,
  requested_channels public.contact_channel[] not null default '{}',
  decision text not null check (decision in ('scheduled', 'rejected', 'sent', 'cancelled')),
  channel public.contact_channel,
  reason text,
  send_at timestamptz,
  expected_value_cents bigint,
  cost_micros bigint,
  dedup_key text not null unique,
  outcome text check (outcome is null or outcome in ('delivered', 'opened', 'replied', 'booked', 'ignored', 'failed')),
  outcome_at timestamptz,
  booking_id uuid references public.reservations (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index contact_log_guest_idx on public.contact_log (guest_id, created_at desc);
create index contact_log_property_idx on public.contact_log (property_id, created_at desc);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  kind text not null check (kind in ('marketing_whatsapp', 'marketing_email', 'retargeting', 'data_processing')),
  -- Nunca premarcado: cada fila es una decisión explícita del huésped.
  granted boolean not null,
  source text not null,
  text_shown text,
  ip inet,
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index consents_guest_idx on public.consents (guest_id, kind, at desc);

create table public.suppressions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  channel text not null,
  reason text not null check (reason in ('unsubscribe', 'bounce', 'complaint', 'manual')),
  at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index suppressions_guest_idx on public.suppressions (guest_id, channel);

create table public.contact_learning (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  segment text not null,
  channel public.contact_channel not null,
  purpose public.contact_purpose not null,
  alpha numeric not null default 1,
  beta numeric not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, segment, channel, purpose)
);

-- ---------- Satisfacción ----------
create table public.surveys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  kind text not null check (kind in ('pulse', 'post_stay', 'custom')),
  questions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  survey_id uuid not null references public.surveys (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  score int check (score is null or score between 1 and 5),
  nps int check (nps is null or nps between 0 and 10),
  answers jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index survey_responses_property_idx on public.survey_responses (property_id, created_at desc);

create table public.feedback_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  unit_id uuid references public.units (id) on delete set null,
  source text not null check (source in ('survey', 'conversation', 'review', 'staff')),
  source_id uuid,
  aspect text not null,
  sentiment smallint not null check (sentiment between -2 and 2),
  severity text not null default 'low' check (severity in ('low', 'medium', 'high')),
  quote text,
  journey_stage text check (journey_stage is null or journey_stage in (
    'anuncio', 'primera_respuesta', 'cotizacion', 'pago', 'pre_llegada', 'llegada', 'estadia', 'salida', 'post_estadia'
  )),
  segment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index feedback_items_property_aspect_idx on public.feedback_items (property_id, aspect, created_at desc);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  platform text not null check (platform in ('google', 'booking', 'tripadvisor', 'airbnb')),
  external_id text,
  rating numeric(3, 1),
  text text,
  author text,
  published_at timestamptz,
  response text,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (property_id, platform, external_id)
);

select private.org_table('channel_connections', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('channel_mappings', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('ari_sync_log', 'business');
select private.org_table('overbooking_alerts', 'business', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('offers', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('offer_impressions', 'business');
select private.org_table('orders', 'business', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('tasks', 'ops', array['owner', 'manager', 'reception', 'housekeeping', 'maintenance', 'sales', 'agency_admin']::member_role[]);
select private.org_table('journeys', 'marketing', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('journey_runs', 'marketing');
select private.org_table('email_domains', 'marketing', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('email_templates', 'marketing', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
select private.org_table('segments', 'marketing', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
select private.org_table('email_campaigns', 'marketing', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
select private.org_table('email_events', 'marketing');
select private.org_table('contact_policies', 'marketing', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('contact_log', 'marketing');
select private.org_table('consents', 'business');
select private.org_table('suppressions', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);
select private.org_table('contact_learning', 'marketing');
select private.org_table('surveys', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('survey_responses', 'business');
select private.org_table('feedback_items', 'business', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('reviews', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
