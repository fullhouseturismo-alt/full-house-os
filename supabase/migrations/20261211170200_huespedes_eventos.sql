-- Día 2: huéspedes, grafo de identidad y eventos.
-- Cada hotel es dueño de sus huéspedes (org_id). Email y teléfono se guardan también como
-- hash SHA-256 en guest_identities.value_hash para mandarlos cifrados a las plataformas.

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  first_name text,
  last_name text,
  display_name text,
  email text,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  country text,
  city text,
  language text not null default 'es',
  birthday date,
  notes text,
  segment text,
  persona_id uuid,
  tags text[] not null default '{}',
  preferences jsonb not null default '{}'::jsonb,
  has_children boolean,
  children_ages int[],
  has_pets boolean,
  timezone text,
  contact_pressure numeric not null default 0,
  last_marketing_contact_at timestamptz,
  lifetime_value_cents bigint not null default 0,
  stays_count int not null default 0,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  merged_into uuid references public.guests (id) on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index guests_org_idx on public.guests (org_id, last_seen_at desc);
create index guests_org_phone_idx on public.guests (org_id, phone_e164);
create index guests_org_email_idx on public.guests (org_id, lower(email));

create table public.guest_identities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  kind text not null check (kind in (
    'phone', 'email', 'wa_id', 'ig_user_id', 'anonymous_id', 'fbclid', 'gclid', 'ttclid',
    'ctwa_clid', 'fbp', 'fbc', 'ga_client_id'
  )),
  value text not null,
  value_hash text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, kind, value)
);
create index guest_identities_guest_idx on public.guest_identities (guest_id);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  anonymous_id text,
  name text not null check (name in (
    'page_view', 'booking_engine_view', 'booking_started', 'booking_abandoned', 'whatsapp_click', 'form_submit',
    'conversation_started', 'message_received', 'message_sent', 'audio_transcribed', 'handoff_requested',
    'lead_qualified', 'quote_sent', 'payment_link_sent', 'deposit_paid', 'reservation_confirmed',
    'reservation_modified', 'reservation_cancelled', 'ota_reservation_received', 'opportunity_lost',
    'pre_arrival_sent', 'checkin_online_completed', 'checked_in', 'request_created', 'task_completed',
    'offer_shown', 'offer_accepted', 'order_placed', 'pulse_answered', 'folio_charge', 'invoice_issued', 'checked_out',
    'nps_answered', 'review_requested', 'review_posted', 'rebooked',
    'contact_scheduled', 'contact_rejected', 'email_sent', 'email_opened', 'email_clicked', 'email_bounced',
    'email_unsubscribed',
    'overbooking_alert', 'channel_sync_failed', 'cash_session_closed', 'daily_close_done',
    'opt_in_granted', 'opt_out'
  )),
  occurred_at timestamptz not null default now(),
  source text,
  channel text,
  ad_platform public.ad_platform,
  ad_account_id text,
  campaign_id text,
  adset_id text,
  ad_id text,
  utm jsonb not null default '{}'::jsonb,
  click_ids jsonb not null default '{}'::jsonb,
  value_cents bigint,
  currency text check (currency is null or currency in ('ARS', 'USD')),
  confidence public.confidence not null default 'proxy',
  dedup_key text not null,
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, dedup_key)
);
create index events_org_occurred_idx on public.events (org_id, occurred_at desc);
create index events_guest_occurred_idx on public.events (guest_id, occurred_at);
create index events_org_name_occurred_idx on public.events (org_id, name, occurred_at);

select private.org_table('guests', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);
select private.org_table('guest_identities', 'business');
select private.org_table('events', 'business');
