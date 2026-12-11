-- Día 2: inventario, tarifas, restricciones, políticas y base de conocimiento del vendedor.
-- El candado contra la doble venta y reserve_inventory() llegan el día 7.

create table public.unit_types (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  description text,
  max_adults int not null default 2 check (max_adults > 0),
  max_children int not null default 0 check (max_children >= 0),
  max_occupancy int not null default 2 check (max_occupancy > 0),
  beds jsonb not null default '[]'::jsonb,
  amenities jsonb not null default '[]'::jsonb,
  photos text[] not null default '{}',
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index unit_types_property_idx on public.unit_types (property_id);

create table public.units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete restrict,
  name text not null,
  code text not null unique default encode(gen_random_bytes(6), 'hex'),
  floor text,
  active boolean not null default true,
  housekeeping_status public.housekeeping_status not null default 'clean',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index units_property_idx on public.units (property_id);
create index units_type_idx on public.units (unit_type_id);

create table public.rate_plans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  includes text,
  deposit_pct numeric(5, 2) not null default 30 check (deposit_pct between 0 and 100),
  cancellation_policy jsonb not null default '{}'::jsonb,
  refundable boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rate_plans_property_idx on public.rate_plans (property_id);

create table public.rates (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  rate_plan_id uuid not null references public.rate_plans (id) on delete cascade,
  date date not null,
  price_cents bigint not null check (price_cents >= 0),
  extra_adult_cents bigint not null default 0 check (extra_adult_cents >= 0),
  extra_child_cents bigint not null default 0 check (extra_child_cents >= 0),
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (unit_type_id, rate_plan_id, date)
);
create index rates_property_date_idx on public.rates (property_id, date);

create table public.restrictions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  rate_plan_id uuid references public.rate_plans (id) on delete cascade,
  channel public.booking_channel,
  date date not null,
  min_nights int check (min_nights is null or min_nights > 0),
  max_nights int check (max_nights is null or max_nights > 0),
  closed boolean not null default false,
  closed_to_arrival boolean not null default false,
  closed_to_departure boolean not null default false,
  min_advance_days int check (min_advance_days is null or min_advance_days >= 0),
  max_advance_days int check (max_advance_days is null or max_advance_days >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (unit_type_id, rate_plan_id, channel, date)
);
create index restrictions_property_date_idx on public.restrictions (property_id, date);

create table public.channel_adjustments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  channel public.booking_channel not null,
  adjustment_pct numeric(6, 2) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, channel)
);

create table public.payment_price_rules (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  method text not null check (method in ('cash', 'transfer', 'debit', 'credit', 'mercadopago')),
  adjustment_pct numeric(6, 2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, method)
);

create table public.policies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  topic text not null check (topic in ('children', 'pets', 'cancellation', 'checkin', 'checkout', 'deposit', 'smoking', 'parking', 'other')),
  text text not null,
  structured jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, topic)
);

create table public.inventory_blocks (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  unit_id uuid references public.units (id) on delete cascade,
  starts_on date not null,
  ends_on date not null,
  source text not null check (source in ('ical', 'pxsol', 'manual', 'maintenance', 'owner_use', 'channel_buffer')),
  channel public.booking_channel,
  reason text,
  external_uid text,
  feed_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_on > starts_on)
);
create index inventory_blocks_property_dates_idx on public.inventory_blocks (property_id, starts_on, ends_on);

create table public.ical_feeds (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id uuid references public.units (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  direction text not null check (direction in ('import', 'export')),
  url text,
  export_token text unique default encode(gen_random_bytes(24), 'hex'),
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.inventory_blocks
  add constraint inventory_blocks_feed_fk foreign key (feed_id) references public.ical_feeds (id) on delete cascade;

create table public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  topic text not null,
  title text not null,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index knowledge_items_property_idx on public.knowledge_items (property_id, topic);

select private.org_table('unit_types', 'ops', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('units', 'ops', array['owner', 'manager', 'reception', 'housekeeping', 'maintenance', 'agency_admin']::member_role[]);
select private.org_table('rate_plans', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('rates', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('restrictions', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('channel_adjustments', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('payment_price_rules', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('policies', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('inventory_blocks', 'business', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('ical_feeds', 'business', array['owner', 'manager', 'agency_admin']::member_role[]);
select private.org_table('knowledge_items', 'business', array['owner', 'manager', 'sales', 'agency_admin']::member_role[]);
