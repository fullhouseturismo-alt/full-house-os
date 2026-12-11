-- Día 2: pauta, integraciones y sistema, finanzas e inteligencia.
-- Más funciones: disponibilidad con marca de verificación y secretos en Vault.

-- ---------- Pauta ----------
create table public.ad_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  platform public.ad_platform not null,
  external_id text not null,
  name text,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  timezone text not null default 'America/Argentina/Buenos_Aires',
  token_secret_id uuid,
  status text not null default 'active' check (status in ('active', 'paused', 'error', 'disconnected')),
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, platform, external_id)
);

create table public.ad_campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts (id) on delete cascade,
  platform public.ad_platform not null,
  external_id text not null,
  name text not null,
  objective text,
  status text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, external_id)
);

create table public.ad_sets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid not null references public.ad_campaigns (id) on delete cascade,
  external_id text not null,
  name text not null,
  status text,
  daily_budget_cents bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, external_id)
);

create table public.creatives (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('video', 'image', 'carousel')),
  asset_paths text[] not null default '{}',
  hook text,
  angle text,
  persona_id uuid,
  copy_variants jsonb not null default '[]'::jsonb,
  brief jsonb not null default '{}'::jsonb,
  status text not null default 'idea' check (status in ('idea', 'approved', 'published', 'archived')),
  meta_creative_id text,
  performance jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.ads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  ad_set_id uuid not null references public.ad_sets (id) on delete cascade,
  external_id text not null,
  name text not null,
  status text,
  creative_id uuid references public.creatives (id) on delete set null,
  preview_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (ad_set_id, external_id)
);

create table public.ad_insights_daily (
  org_id uuid not null references public.organizations (id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts (id) on delete cascade,
  platform public.ad_platform not null,
  level text not null check (level in ('ad', 'adset', 'campaign')),
  external_id text not null,
  date date not null,
  spend_cents bigint not null default 0,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  frequency numeric(8, 3) not null default 0,
  clicks bigint not null default 0,
  outbound_clicks bigint not null default 0,
  video_3s_views bigint not null default 0,
  video_thruplays bigint not null default 0,
  conversations_started bigint not null default 0,
  platform_conversions bigint not null default 0,
  platform_conversion_value_cents bigint not null default 0,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, level, external_id, date)
);
create index ad_insights_daily_account_date_idx on public.ad_insights_daily (ad_account_id, date);
create index ad_insights_daily_org_date_idx on public.ad_insights_daily (org_id, date);

create table public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  name text not null,
  scope jsonb not null default '{}'::jsonb,
  condition jsonb not null default '{}'::jsonb,
  action text not null check (action in ('pause', 'scale_budget', 'alert')),
  action_params jsonb not null default '{}'::jsonb,
  cooldown_hours int not null default 24,
  mode text not null default 'dry_run' check (mode in ('dry_run', 'live')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.rule_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  rule_id uuid not null references public.automation_rules (id) on delete cascade,
  target_external_id text,
  evaluated_at timestamptz not null default now(),
  matched boolean not null default false,
  action_taken text,
  dry_run boolean not null default true,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------- Integraciones y sistema ----------
create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  provider text not null check (provider in (
    'whatsapp', 'instagram', 'mercadopago', 'channex', 'pxsol', 'ical', 'afipsdk',
    'meta_ads', 'google_ads', 'tiktok_ads', 'ga4', 'resend'
  )),
  external_ids jsonb not null default '{}'::jsonb,
  secret_id uuid,
  status text not null default 'pending' check (status in ('pending', 'active', 'error', 'disconnected')),
  last_check_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (org_id, property_id, provider)
);
create index integrations_whatsapp_idx on public.integrations ((external_ids ->> 'phone_number_id'))
  where provider = 'whatsapp';

-- Sin org_id: lo escriben solo los webhooks (clave secreta). Nadie lo lee desde la interfaz.
create table public.webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  external_id text not null,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  processed_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, external_id)
);
create index webhook_events_pending_idx on public.webhook_events (received_at) where processed_at is null;

create table public.outbox (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind public.outbox_kind not null,
  payload jsonb not null,
  dedup_key text not null unique,
  status public.outbox_status not null default 'pending',
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  response jsonb,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index outbox_pending_idx on public.outbox (next_attempt_at) where status in ('pending', 'failed');

create table public.ai_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  purpose text not null,
  model text not null,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  cache_read_tokens int not null default 0,
  cache_write_tokens int not null default 0,
  cost_micros bigint not null default 0,
  latency_ms int,
  conversation_id uuid references public.conversations (id) on delete set null,
  success boolean not null default true,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_runs_org_created_idx on public.ai_runs (org_id, created_at desc);
alter table public.messages
  add constraint messages_ai_run_fk foreign key (ai_run_id) references public.ai_runs (id) on delete set null;

-- Sin org_id: pruebas del vendedor, solo para Full House (clave secreta).
create table public.eval_runs (
  id uuid primary key default gen_random_uuid(),
  suite text not null,
  prompt_version text,
  cases_total int not null default 0,
  passed int not null default 0,
  scores jsonb not null default '{}'::jsonb,
  report_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  kind text not null check (kind in ('ai', 'whatsapp', 'email')),
  monthly_limit_cents bigint not null check (monthly_limit_cents >= 0),
  alert_pct int not null default 80 check (alert_pct between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (org_id, property_id, kind)
);

-- ---------- Finanzas e inteligencia ----------
create table public.costs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  category text not null check (category in ('fixed', 'variable', 'marketing', 'payroll', 'services', 'other')),
  name text not null,
  amount_cents bigint not null check (amount_cents >= 0),
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  period_month date not null check (extract(day from period_month) = 1),
  recurring boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index costs_property_month_idx on public.costs (property_id, period_month);

create table public.kpi_daily (
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  date date not null,
  units_available int not null default 0,
  units_sold int not null default 0,
  room_revenue_cents bigint not null default 0,
  extras_revenue_cents bigint not null default 0,
  adr_cents bigint,
  occupancy numeric(6, 4),
  revpar_cents bigint,
  trevpar_cents bigint,
  ad_spend_cents bigint not null default 0,
  direct_bookings int not null default 0,
  ota_bookings int not null default 0,
  commission_cents bigint not null default 0,
  commission_avoided_cents bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (property_id, date)
);

create table public.personas (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  description text,
  size int,
  avg_value_cents bigint,
  traits jsonb not null default '{}'::jsonb,
  best_offers jsonb not null default '[]'::jsonb,
  brief jsonb not null default '{}'::jsonb,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.guests
  add constraint guests_persona_fk foreign key (persona_id) references public.personas (id) on delete set null;
alter table public.creatives
  add constraint creatives_persona_fk foreign key (persona_id) references public.personas (id) on delete set null;

select private.org_table('ad_accounts', 'marketing', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('ad_campaigns', 'marketing');
select private.org_table('ad_sets', 'marketing');
select private.org_table('creatives', 'marketing', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('ads', 'marketing');
select private.org_table('ad_insights_daily', 'marketing');
select private.org_table('automation_rules', 'marketing', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('rule_runs', 'marketing');
select private.org_table('integrations', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('outbox', 'marketing');
select private.org_table('ai_runs', 'marketing');
select private.org_table('budgets', 'management', array['owner', 'agency_admin']::member_role[]);
select private.org_table('costs', 'management', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('kpi_daily', 'management');
select private.org_table('personas', 'marketing');

alter table public.webhook_events enable row level security;
alter table public.eval_runs enable row level security;
revoke all on public.webhook_events, public.eval_runs from anon, authenticated;
create trigger webhook_events_updated_at before update on public.webhook_events
  for each row execute function public.set_updated_at();
create trigger eval_runs_updated_at before update on public.eval_runs
  for each row execute function public.set_updated_at();

-- ---------- Secretos de cada hotel (Vault) ----------
-- Solo el rol de servicio (webhooks y tareas) guarda y lee secretos. Las tablas guardan el id.
create extension if not exists supabase_vault;

create or replace function public.store_secret(p_secret text, p_name text, p_description text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then
    select vault.create_secret(p_secret, p_name, p_description) into v_id;
  else
    perform vault.update_secret(v_id, p_secret, p_name, p_description);
  end if;
  return v_id;
end;
$$;

create or replace function public.read_secret(p_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where id = p_id
$$;

revoke execute on function public.store_secret(text, text, text) from public, anon, authenticated;
revoke execute on function public.read_secret(uuid) from public, anon, authenticated;
grant execute on function public.store_secret(text, text, text) to service_role;
grant execute on function public.read_secret(uuid) to service_role;

-- ---------- Disponibilidad ----------
-- Por tipo de unidad y noche: unidades activas menos noches ocupadas (con y sin unidad asignada)
-- menos bloqueos (incluido el colchón del canal pedido). "verified" dice si la fuente está al día:
-- interno siempre; Channex si el último envío salió bien; iCal y Pxsol si sincronizaron hace menos de 30 minutos.
-- Corre con los permisos de quien la llama (RLS); las tareas usan la clave secreta.
create or replace function public.availability(
  p_property_id uuid,
  p_check_in date,
  p_check_out date,
  p_channel public.booking_channel default null
)
returns table (
  unit_type_id uuid,
  night date,
  units_total int,
  units_booked int,
  units_blocked int,
  available int,
  verified boolean
)
language sql stable set search_path = public as $$
  with nights as (
    select d::date as night
    from generate_series(p_check_in, p_check_out - 1, interval '1 day') d
  ),
  types as (
    select ut.id as unit_type_id,
      (select count(*) from units u where u.unit_type_id = ut.id and u.active)::int as units_total
    from unit_types ut
    where ut.property_id = p_property_id
  ),
  source as (
    select p.source_of_truth from properties p where p.id = p_property_id
  ),
  fresh as (
    select case s.source_of_truth
      when 'internal' then true
      when 'channex' then coalesce((
        select l.status = 'ok' from ari_sync_log l
        where l.property_id = p_property_id and l.kind in ('push_delta', 'push_full')
        order by l.at desc limit 1), false)
      when 'ical_only' then coalesce((
        select bool_and(f.last_synced_at > now() - interval '30 minutes') from ical_feeds f
        where f.property_id = p_property_id and f.direction = 'import'), false)
      when 'pxsol' then coalesce((
        select c.last_pull_at > now() - interval '30 minutes' from channel_connections c
        where c.property_id = p_property_id and c.provider = 'pxsol'), false)
    end as verified
    from source s
  )
  select
    t.unit_type_id,
    n.night,
    t.units_total,
    (
      (select count(*) from reservation_units ru join units u on u.id = ru.unit_id
        where u.unit_type_id = t.unit_type_id and ru.active and ru.stay @> n.night)
      + (select count(*) from reservations r
        where r.unit_type_id = t.unit_type_id
          and r.status in ('tentative', 'confirmed', 'checked_in')
          and n.night >= r.check_in and n.night < r.check_out
          and not exists (select 1 from reservation_units ru where ru.reservation_id = r.id))
    )::int as units_booked,
    (select count(*) from inventory_blocks b
      where b.unit_type_id = t.unit_type_id
        and n.night >= b.starts_on and n.night < b.ends_on
        and (b.source <> 'channel_buffer' or b.channel = p_channel))::int as units_blocked,
    greatest(0,
      t.units_total
      - (select count(*) from reservation_units ru join units u on u.id = ru.unit_id
          where u.unit_type_id = t.unit_type_id and ru.active and ru.stay @> n.night)
      - (select count(*) from reservations r
          where r.unit_type_id = t.unit_type_id
            and r.status in ('tentative', 'confirmed', 'checked_in')
            and n.night >= r.check_in and n.night < r.check_out
            and not exists (select 1 from reservation_units ru where ru.reservation_id = r.id))
      - (select count(*) from inventory_blocks b
          where b.unit_type_id = t.unit_type_id
            and n.night >= b.starts_on and n.night < b.ends_on
            and (b.source <> 'channel_buffer' or b.channel = p_channel))
    )::int as available,
    coalesce((select verified from fresh), false) as verified
  from types t cross join nights n
  order by t.unit_type_id, n.night
$$;
revoke execute on function public.availability(uuid, date, date, public.booking_channel) from public, anon;
grant execute on function public.availability(uuid, date, date, public.booking_channel) to authenticated, service_role;
