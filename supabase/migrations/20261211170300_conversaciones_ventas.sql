-- Día 2: conversaciones, mensajes, plantillas de WhatsApp, oportunidades y cotizaciones.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  channel public.channel not null,
  external_thread_id text,
  status text not null default 'open' check (status in ('open', 'snoozed', 'closed')),
  assigned_user_id uuid references auth.users (id) on delete set null,
  bot_state text not null default 'active' check (bot_state in ('active', 'paused_by_human', 'handoff_requested')),
  bot_mode_override public.bot_mode,
  last_message_at timestamptz,
  last_inbound_at timestamptz,
  service_window_expires_at timestamptz,
  free_entry_window_expires_at timestamptz,
  referral jsonb,
  summary text,
  intent text,
  sentiment smallint check (sentiment is null or sentiment between -2 and 2),
  lead_score int check (lead_score is null or lead_score between 0 and 100),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (property_id, channel, external_thread_id)
);
create index conversations_inbox_idx on public.conversations (property_id, status, last_message_at desc);
create index conversations_guest_idx on public.conversations (guest_id);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  direction text not null check (direction in ('in', 'out')),
  sender_type public.sender_type not null,
  sender_user_id uuid references auth.users (id) on delete set null,
  body text,
  media_type text,
  media_path text,
  transcript text,
  external_id text unique,
  status text not null default 'sent' check (status in ('queued', 'sent', 'delivered', 'read', 'failed')),
  draft_status text check (draft_status is null or draft_status in ('proposed', 'approved', 'edited', 'rejected')),
  ai_run_id uuid,
  pricing_category text check (pricing_category is null or pricing_category in ('service', 'utility', 'marketing', 'free_entry', 'free_tier')),
  cost_micros bigint not null default 0,
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, sent_at);

create table public.message_templates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  language text not null default 'es_AR',
  category text not null check (category in ('marketing', 'utility')),
  body text not null,
  variables jsonb not null default '[]'::jsonb,
  meta_template_id text,
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, name, language)
);

create table public.opportunities (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  conversation_id uuid references public.conversations (id) on delete set null,
  stage public.opportunity_stage not null default 'new',
  check_in date,
  check_out date,
  adults int check (adults is null or adults >= 0),
  children int check (children is null or children >= 0),
  children_ages int[],
  unit_type_id uuid references public.unit_types (id) on delete set null,
  occasion text,
  estimated_value_cents bigint,
  lead_score int check (lead_score is null or lead_score between 0 and 100),
  lost_reason text,
  owner_type text not null default 'ai' check (owner_type in ('ai', 'human')),
  owner_user_id uuid references auth.users (id) on delete set null,
  qualified_at timestamptz,
  quoted_at timestamptz,
  won_at timestamptz,
  lost_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (stage <> 'lost' or lost_reason is not null),
  check (check_out is null or check_in is null or check_out > check_in)
);
create index opportunities_pipeline_idx on public.opportunities (property_id, stage, updated_at desc);
create index opportunities_guest_idx on public.opportunities (guest_id);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  opportunity_id uuid references public.opportunities (id) on delete set null,
  guest_id uuid references public.guests (id) on delete set null,
  items jsonb not null default '[]'::jsonb,
  subtotal_cents bigint not null default 0,
  total_cents bigint not null default 0,
  deposit_cents bigint not null default 0,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  valid_until timestamptz,
  payment_options jsonb not null default '{}'::jsonb,
  availability_verified boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'sent', 'accepted', 'expired', 'paid')),
  created_by_type text not null default 'ai' check (created_by_type in ('ai', 'human')),
  mp_order_id text,
  payment_link text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index quotes_opportunity_idx on public.quotes (opportunity_id);

select private.org_table('conversations', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);
select private.org_table('messages', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);
select private.org_table('message_templates', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('opportunities', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);
select private.org_table('quotes', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);

-- Tiempo real para la bandeja.
alter publication supabase_realtime add table public.conversations, public.messages;
