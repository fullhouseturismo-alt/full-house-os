-- Día 2: reservas, unidades asignadas, grupos, pagos, cuentas, caja, facturas,
-- ficha de pasajeros, registro de limpieza y atribución.
-- Nadie escribe reservas a mano: desde el día 7 todo pasa por reserve_inventory() (src/domain/pms/).
-- Por eso reservations y reservation_units no tienen políticas de escritura para la interfaz.

create table public.reservation_groups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  contact_guest_id uuid references public.guests (id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  opportunity_id uuid references public.opportunities (id) on delete set null,
  quote_id uuid references public.quotes (id) on delete set null,
  group_id uuid references public.reservation_groups (id) on delete set null,
  unit_type_id uuid not null references public.unit_types (id) on delete restrict,
  rate_plan_id uuid references public.rate_plans (id) on delete set null,
  check_in date not null,
  check_out date not null,
  nights int generated always as (check_out - check_in) stored,
  adults int not null default 2 check (adults >= 0),
  children int not null default 0 check (children >= 0),
  children_ages int[],
  status public.reservation_status not null default 'tentative',
  channel public.booking_channel not null,
  external_ref text,
  channex_booking_id text unique,
  ota_commission_pct numeric(5, 2) not null default 0,
  room_revenue_cents bigint not null default 0,
  extras_revenue_cents bigint not null default 0,
  total_cents bigint not null default 0,
  paid_cents bigint not null default 0,
  balance_cents bigint generated always as (total_cents - paid_cents) stored,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  guest_token text not null unique default encode(gen_random_bytes(24), 'hex'),
  arrival_time time,
  special_requests text,
  cancelled_at timestamptz,
  cancel_reason text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in)
);
create index reservations_property_dates_idx on public.reservations (property_id, check_in, check_out);
create index reservations_guest_idx on public.reservations (guest_id);
create index reservations_property_status_idx on public.reservations (property_id, status);

create table public.reservation_units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete restrict,
  stay daterange not null check (not isempty(stay)),
  -- Lo mantiene el trigger de reservations: true si la reserva está en tentative, confirmed o checked_in.
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reservation_units_unit_idx on public.reservation_units (unit_id);
create index reservation_units_reservation_idx on public.reservation_units (reservation_id);

create or replace function public.sync_reservation_units_active()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.reservation_units
  set active = new.status in ('tentative', 'confirmed', 'checked_in')
  where reservation_id = new.id;
  return new;
end;
$$;
create trigger reservations_sync_units after update of status on public.reservations
  for each row when (old.status is distinct from new.status)
  execute function public.sync_reservation_units_active();

create table public.cash_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  opened_by uuid references auth.users (id) on delete set null,
  opened_at timestamptz not null default now(),
  opening_cents bigint not null default 0,
  closed_by uuid references auth.users (id) on delete set null,
  closed_at timestamptz,
  expected jsonb not null default '{}'::jsonb,
  counted jsonb not null default '{}'::jsonb,
  difference_cents bigint,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cash_sessions_property_idx on public.cash_sessions (property_id, opened_at desc);

create table public.folios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid references public.reservations (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  kind text not null default 'main' check (kind in ('main', 'split')),
  status text not null default 'open' check (status in ('open', 'closed')),
  -- Lo mantiene el trigger de folio_items: cargos menos pagos.
  balance_cents bigint not null default 0,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index folios_reservation_idx on public.folios (reservation_id);

create table public.folio_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  folio_id uuid not null references public.folios (id) on delete cascade,
  kind text not null check (kind in ('room_night', 'extra', 'order', 'consumption', 'tax', 'adjustment', 'payment', 'refund')),
  description text not null,
  quantity numeric(10, 2) not null default 1,
  unit_price_cents bigint not null default 0,
  -- Cargos en positivo; pagos en negativo; devoluciones en positivo.
  amount_cents bigint not null,
  posted_for date,
  source_ref text,
  created_by uuid references auth.users (id) on delete set null,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index folio_items_folio_idx on public.folio_items (folio_id);

create or replace function public.refresh_folio_balance()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_folio uuid := coalesce(new.folio_id, old.folio_id);
begin
  update public.folios
  set balance_cents = coalesce((select sum(amount_cents) from public.folio_items where folio_id = v_folio), 0)
  where id = v_folio;
  return null;
end;
$$;
create trigger folio_items_balance after insert or update or delete on public.folio_items
  for each row execute function public.refresh_folio_balance();

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid references public.reservations (id) on delete set null,
  quote_id uuid references public.quotes (id) on delete set null,
  folio_id uuid references public.folios (id) on delete set null,
  cash_session_id uuid references public.cash_sessions (id) on delete set null,
  provider text not null check (provider in ('mercadopago', 'transfer', 'cash', 'debit', 'credit', 'ota_collect', 'other')),
  provider_payment_id text unique,
  amount_cents bigint not null,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  status public.payment_status not null default 'pending',
  method_detail text,
  fee_cents bigint not null default 0,
  paid_at timestamptz,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index payments_reservation_idx on public.payments (reservation_id);
create index payments_property_paid_idx on public.payments (property_id, paid_at desc);

create table public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  cash_session_id uuid not null references public.cash_sessions (id) on delete cascade,
  kind text not null check (kind in ('payment_in', 'refund_out', 'withdrawal', 'deposit', 'expense')),
  method text not null check (method in ('cash', 'transfer', 'debit', 'credit', 'mercadopago', 'other')),
  amount_cents bigint not null,
  payment_id uuid references public.payments (id) on delete set null,
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cash_movements_session_idx on public.cash_movements (cash_session_id);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  folio_id uuid references public.folios (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  invoice_type public.invoice_type not null,
  point_of_sale int not null check (point_of_sale > 0),
  number bigint,
  customer_tax_id text,
  customer_name text,
  customer_tax_condition text,
  net_cents bigint not null default 0,
  vat_cents bigint not null default 0,
  total_cents bigint not null default 0,
  cae text,
  cae_due_date date,
  pdf_path text,
  environment text not null default 'homologation' check (environment in ('homologation', 'production')),
  status text not null default 'draft' check (status in ('draft', 'issued', 'failed')),
  related_invoice_id uuid references public.invoices (id) on delete set null,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (property_id, environment, invoice_type, point_of_sale, number)
);
create index invoices_property_idx on public.invoices (property_id, created_at desc);

create table public.guest_registrations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid not null references public.reservations (id) on delete cascade,
  guest_id uuid references public.guests (id) on delete set null,
  is_primary boolean not null default false,
  first_name text not null,
  last_name text not null,
  document_type text,
  document_number_encrypted bytea,
  nationality text,
  birth_date date,
  address text,
  vehicle_plate text,
  signature_path text,
  document_photo_path text,
  completed_via text check (completed_via is null or completed_via in ('online', 'front_desk')),
  completed_at timestamptz,
  retain_until date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index guest_registrations_reservation_idx on public.guest_registrations (reservation_id);

create table public.housekeeping_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id uuid not null references public.units (id) on delete cascade,
  from_status public.housekeeping_status,
  to_status public.housekeeping_status not null,
  user_id uuid references auth.users (id) on delete set null,
  at timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index housekeeping_logs_unit_idx on public.housekeeping_logs (unit_id, at desc);

create table public.attributions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  reservation_id uuid references public.reservations (id) on delete cascade,
  opportunity_id uuid references public.opportunities (id) on delete cascade,
  model text not null check (model in ('ctwa', 'last_paid_click', 'first_touch', 'self_reported')),
  ad_platform public.ad_platform,
  campaign_id text,
  adset_id text,
  ad_id text,
  utm jsonb not null default '{}'::jsonb,
  confidence public.confidence not null,
  weight numeric not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (reservation_id is not null or opportunity_id is not null)
);
create index attributions_reservation_idx on public.attributions (reservation_id);
create index attributions_ad_idx on public.attributions (org_id, ad_id);

select private.org_table('reservation_groups', 'business', array['owner', 'manager', 'reception', 'sales', 'agency_admin']::member_role[]);
select private.org_table('reservations', 'business');
select private.org_table('reservation_units', 'business');
select private.org_table('cash_sessions', 'finance', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('folios', 'finance', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('folio_items', 'finance', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('payments', 'finance', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('cash_movements', 'finance', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('invoices', 'finance');
select private.org_table('guest_registrations', 'finance', array['owner', 'manager', 'reception', 'agency_admin']::member_role[]);
select private.org_table('housekeeping_logs', 'ops', array['owner', 'manager', 'reception', 'housekeeping', 'maintenance', 'agency_admin']::member_role[]);
select private.org_table('attributions', 'business');

-- El número de documento cifrado no se lee directo: el día 9 se agrega una función que
-- deja registro en audit_log. Desde la interfaz se ven todas las columnas menos esa.
revoke select on public.guest_registrations from authenticated;
grant select (
  id, org_id, property_id, reservation_id, guest_id, is_primary, first_name, last_name, document_type,
  nationality, birth_date, address, vehicle_plate, signature_path, document_photo_path, completed_via,
  completed_at, retain_until, created_at, updated_at
) on public.guest_registrations to authenticated;

-- Valor de vida y estadías del huésped, al confirmar, cerrar o cancelar reservas.
create or replace function public.refresh_guest_value()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_guest uuid;
begin
  for v_guest in
    select distinct g from unnest(array[new.guest_id, case when tg_op = 'UPDATE' then old.guest_id end]) g
    where g is not null
  loop
    update public.guests
    set lifetime_value_cents = coalesce((
          select sum(total_cents) from public.reservations
          where guest_id = v_guest and status in ('confirmed', 'checked_in', 'checked_out')), 0),
        stays_count = (
          select count(*) from public.reservations where guest_id = v_guest and status = 'checked_out')
    where id = v_guest;
  end loop;
  return null;
end;
$$;
revoke execute on function public.refresh_guest_value() from public, anon, authenticated;
create trigger reservations_guest_value
  after insert or update of status, total_cents, guest_id on public.reservations
  for each row execute function public.refresh_guest_value();
