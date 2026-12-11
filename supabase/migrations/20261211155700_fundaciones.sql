-- Día 1: fundaciones multi-cliente.
-- Enums, organizaciones, alojamientos, membresías, perfiles, bitácora de auditoría,
-- funciones de acceso y seguridad por fila. Crea la organización agencia "Full House".

-- ============================================================
-- Enums (todos los del modelo, así el día 2 ya los tiene)
-- ============================================================
create type public.org_kind as enum ('agency', 'client', 'destination');
create type public.member_role as enum (
  'owner', 'manager', 'reception', 'sales', 'housekeeping', 'maintenance',
  'agency_admin', 'agency_analyst', 'destination_viewer'
);
create type public.property_type as enum ('hotel', 'cabins', 'apart_hotel', 'boutique', 'hostel', 'other');
create type public.availability_source as enum ('internal', 'channex', 'pxsol', 'ical_only');
create type public.channel as enum ('whatsapp', 'instagram', 'webchat', 'email', 'phone');
create type public.sender_type as enum ('guest', 'ai', 'human', 'system');
create type public.bot_mode as enum ('off', 'shadow', 'copilot', 'autopilot');
create type public.opportunity_stage as enum ('new', 'qualified', 'quoted', 'deposit_pending', 'confirmed', 'lost');
create type public.reservation_status as enum ('tentative', 'confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show');
create type public.booking_channel as enum (
  'direct_whatsapp', 'direct_web', 'direct_phone', 'direct_instagram', 'direct_email',
  'booking', 'airbnb', 'expedia', 'despegar', 'google', 'agoda', 'hostelworld', 'agency', 'walk_in', 'other'
);
create type public.payment_status as enum ('pending', 'approved', 'rejected', 'refunded', 'cancelled');
create type public.confidence as enum ('verified', 'proxy', 'hypothesis');
create type public.task_type as enum ('housekeeping', 'maintenance', 'request', 'incident', 'recovery', 'sales_followup', 'overbooking');
create type public.task_status as enum ('open', 'in_progress', 'done', 'cancelled');
create type public.offer_category as enum (
  'food', 'drinks', 'kids', 'spa', 'experience', 'upgrade', 'late_checkout', 'early_checkin', 'transfer', 'gift', 'other'
);
create type public.offer_window as enum (
  'booking', 'pre_arrival_7d', 'pre_arrival_72h', 'pre_arrival_24h', 'arrival_day', 'first_evening', 'mid_stay', 'pre_checkout', 'post_stay'
);
create type public.ad_platform as enum ('meta', 'google', 'tiktok');
create type public.outbox_kind as enum (
  'meta_capi_web', 'meta_capi_messaging', 'google_click_conversion', 'google_enhanced_conversion', 'tiktok_event',
  'ga4_event', 'whatsapp_message', 'email', 'channex_ari', 'meta_custom_audience'
);
create type public.outbox_status as enum ('pending', 'sent', 'failed', 'dead');
create type public.housekeeping_status as enum ('dirty', 'clean', 'inspected', 'out_of_service');
create type public.contact_channel as enum (
  'whatsapp_session', 'email', 'whatsapp_invite', 'retargeting', 'whatsapp_template_marketing', 'whatsapp_template_utility'
);
create type public.contact_purpose as enum ('marketing', 'relationship', 'service', 'recovery');
create type public.invoice_type as enum ('A', 'B', 'C', 'NC_A', 'NC_B', 'NC_C');
create type public.agency_access_level as enum ('full', 'commercial');

-- ============================================================
-- updated_at automático
-- ============================================================
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ============================================================
-- Tablas
-- ============================================================
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  kind public.org_kind not null default 'client',
  name text not null check (length(trim(name)) > 0),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  settings jsonb not null default '{}'::jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.agency_clients (
  agency_org_id uuid not null references public.organizations (id) on delete cascade,
  client_org_id uuid not null references public.organizations (id) on delete cascade,
  access_level public.agency_access_level not null default 'full',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (agency_org_id, client_org_id),
  check (agency_org_id <> client_org_id)
);
create index agency_clients_client_idx on public.agency_clients (client_org_id);

create table public.properties (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  type public.property_type not null default 'hotel',
  city text,
  province text,
  country text not null default 'AR',
  timezone text not null default 'America/Argentina/Buenos_Aires',
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  source_of_truth public.availability_source not null default 'internal',
  settings jsonb not null default '{}'::jsonb,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slug)
);
create index properties_org_idx on public.properties (org_id);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid references public.properties (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (user_id, org_id, property_id)
);
create index memberships_user_idx on public.memberships (user_id);
create index memberships_org_idx on public.memberships (org_id);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text,
  full_name text,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references auth.users (id) on delete set null,
  action text not null,
  entity text not null,
  entity_id uuid,
  diff jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index audit_log_org_created_idx on public.audit_log (org_id, created_at desc);

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger agency_clients_updated_at before update on public.agency_clients
  for each row execute function public.set_updated_at();
create trigger properties_updated_at before update on public.properties
  for each row execute function public.set_updated_at();
create trigger memberships_updated_at before update on public.memberships
  for each row execute function public.set_updated_at();
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger audit_log_updated_at before update on public.audit_log
  for each row execute function public.set_updated_at();

-- ============================================================
-- Funciones de acceso (docs/MODELO-DATOS.md)
-- ============================================================

-- Organizaciones a las que el usuario tiene acceso: las propias y, si es de una agencia, las de sus clientes.
create or replace function public.user_org_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select m.org_id from memberships m where m.user_id = auth.uid()
  union
  select ac.client_org_id
  from agency_clients ac
  join memberships m on m.org_id = ac.agency_org_id
  where m.user_id = auth.uid() and m.role in ('agency_admin', 'agency_analyst')
$$;

create or replace function public.has_org_access(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select target in (select public.user_org_ids())
$$;

create or replace function public.has_org_role(target uuid, roles public.member_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m
    where m.user_id = auth.uid() and m.org_id = target and m.role = any(roles)
  ) or exists (
    select 1 from agency_clients ac join memberships m on m.org_id = ac.agency_org_id
    where ac.client_org_id = target and m.user_id = auth.uid() and m.role = 'agency_admin'
      and 'agency_admin' = any(roles)
  )
$$;

-- Rol propio del usuario en la organización, sin contar el acceso por agencia.
create or replace function public.has_direct_role(target uuid, roles public.member_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m
    where m.user_id = auth.uid() and m.org_id = target and m.role = any(roles)
  )
$$;

-- Acceso a un alojamiento: membresía de todo el org, membresía de ese alojamiento, o agencia.
create or replace function public.has_property_access(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from properties p
    where p.id = target and (
      exists (
        select 1 from memberships m
        where m.user_id = auth.uid() and m.org_id = p.org_id
          and (m.property_id is null or m.property_id = p.id)
      )
      or exists (
        select 1 from agency_clients ac join memberships m on m.org_id = ac.agency_org_id
        where ac.client_org_id = p.org_id and m.user_id = auth.uid()
          and m.role in ('agency_admin', 'agency_analyst')
      )
    )
  )
$$;

-- Finanzas: owner y manager del hotel; agency_admin solo si el nivel de acceso es 'full'.
create or replace function public.has_finance_access(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m
    where m.user_id = auth.uid() and m.org_id = target and m.role in ('owner', 'manager')
  ) or exists (
    select 1 from agency_clients ac join memberships m on m.org_id = ac.agency_org_id
    where ac.client_org_id = target and m.user_id = auth.uid()
      and m.role = 'agency_admin' and ac.access_level = 'full'
  )
$$;

-- Es miembro de la agencia con alguno de estos roles.
create or replace function public.is_agency_member(roles public.member_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m join organizations o on o.id = m.org_id
    where m.user_id = auth.uid() and o.kind = 'agency' and m.role = any(roles)
  )
$$;

revoke execute on function public.user_org_ids() from public, anon;
revoke execute on function public.has_org_access(uuid) from public, anon;
revoke execute on function public.has_org_role(uuid, public.member_role[]) from public, anon;
revoke execute on function public.has_direct_role(uuid, public.member_role[]) from public, anon;
revoke execute on function public.has_property_access(uuid) from public, anon;
revoke execute on function public.has_finance_access(uuid) from public, anon;
revoke execute on function public.is_agency_member(public.member_role[]) from public, anon;
grant execute on function public.user_org_ids() to authenticated;
grant execute on function public.has_org_access(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, public.member_role[]) to authenticated;
grant execute on function public.has_direct_role(uuid, public.member_role[]) to authenticated;
grant execute on function public.has_property_access(uuid) to authenticated;
grant execute on function public.has_finance_access(uuid) to authenticated;
grant execute on function public.is_agency_member(public.member_role[]) to authenticated;

-- ============================================================
-- Seguridad por fila
-- ============================================================
alter table public.organizations enable row level security;
alter table public.agency_clients enable row level security;
alter table public.properties enable row level security;
alter table public.memberships enable row level security;
alter table public.profiles enable row level security;
alter table public.audit_log enable row level security;

revoke all on public.organizations, public.agency_clients, public.properties,
  public.memberships, public.profiles, public.audit_log from anon;

-- organizations
create policy organizations_select on public.organizations for select to authenticated
  using (public.has_org_access(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_org_role(id, array['owner', 'agency_admin']::public.member_role[]))
  with check (public.has_org_role(id, array['owner', 'agency_admin']::public.member_role[]));
-- Las organizaciones nuevas se crean con create_client_property().

-- agency_clients: la ven la agencia y el cliente; el nivel de acceso lo cambia solo el dueño.
create policy agency_clients_select on public.agency_clients for select to authenticated
  using (public.has_org_access(agency_org_id) or public.has_org_access(client_org_id));
create policy agency_clients_update on public.agency_clients for update to authenticated
  using (public.has_direct_role(client_org_id, array['owner']::public.member_role[]))
  with check (public.has_direct_role(client_org_id, array['owner']::public.member_role[]));

-- properties
create policy properties_select on public.properties for select to authenticated
  using (public.has_property_access(id));
create policy properties_insert on public.properties for insert to authenticated
  with check (public.has_org_role(org_id, array['owner', 'agency_admin']::public.member_role[]));
create policy properties_update on public.properties for update to authenticated
  using (public.has_org_role(org_id, array['owner', 'manager', 'agency_admin']::public.member_role[]))
  with check (public.has_org_role(org_id, array['owner', 'manager', 'agency_admin']::public.member_role[]));
create policy properties_delete on public.properties for delete to authenticated
  using (public.has_org_role(org_id, array['owner', 'agency_admin']::public.member_role[]));

-- memberships: cada uno ve las suyas y las de las organizaciones a las que accede.
-- Los roles de agencia solo se asignan en organizaciones de tipo agencia.
create policy memberships_select on public.memberships for select to authenticated
  using (user_id = auth.uid() or public.has_org_access(org_id));
create policy memberships_insert on public.memberships for insert to authenticated
  with check (
    public.has_org_role(org_id, array['owner', 'agency_admin']::public.member_role[])
    and (
      role not in ('agency_admin', 'agency_analyst')
      or exists (select 1 from public.organizations o where o.id = org_id and o.kind = 'agency')
    )
  );
create policy memberships_update on public.memberships for update to authenticated
  using (public.has_org_role(org_id, array['owner', 'agency_admin']::public.member_role[]))
  with check (
    public.has_org_role(org_id, array['owner', 'agency_admin']::public.member_role[])
    and (
      role not in ('agency_admin', 'agency_analyst')
      or exists (select 1 from public.organizations o where o.id = org_id and o.kind = 'agency')
    )
  );
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.has_org_role(org_id, array['owner', 'agency_admin']::public.member_role[]));

-- profiles: el propio y los de quienes comparten organización.
create policy profiles_select on public.profiles for select to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.memberships m
      where m.user_id = profiles.user_id and public.has_org_access(m.org_id)
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- audit_log: se lee por organización; se escribe solo a nombre propio; no se edita ni se borra.
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.has_org_access(org_id));
create policy audit_log_insert on public.audit_log for insert to authenticated
  with check (public.has_org_access(org_id) and user_id = auth.uid());

-- ============================================================
-- Perfil automático al crear un usuario
-- ============================================================
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, email, full_name)
  values (new.id, new.email, new.raw_user_meta_data ->> 'full_name')
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- Alta de cliente con su primer alojamiento (lo usa la consola Full House)
-- ============================================================
create or replace function public.create_client_property(
  p_client_name text,
  p_property_name text,
  p_property_slug text,
  p_type public.property_type,
  p_city text,
  p_province text,
  p_access_level public.agency_access_level default 'full'
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_agency uuid;
  v_client uuid;
  v_property uuid;
begin
  select m.org_id into v_agency
  from memberships m join organizations o on o.id = m.org_id
  where m.user_id = auth.uid() and o.kind = 'agency' and m.role = 'agency_admin'
  limit 1;

  if v_agency is null then
    raise exception 'Solo un administrador de Full House puede dar de alta clientes'
      using errcode = '42501';
  end if;

  insert into organizations (kind, name, slug)
  values ('client', trim(p_client_name), p_property_slug)
  returning id into v_client;

  insert into agency_clients (agency_org_id, client_org_id, access_level)
  values (v_agency, v_client, p_access_level);

  insert into properties (org_id, name, slug, type, city, province)
  values (v_client, trim(p_property_name), p_property_slug, p_type, nullif(trim(p_city), ''), nullif(trim(p_province), ''))
  returning id into v_property;

  insert into audit_log (org_id, user_id, action, entity, entity_id, diff)
  values (v_client, auth.uid(), 'create', 'properties', v_property,
          jsonb_build_object('name', p_property_name, 'client', p_client_name));

  return v_property;
end;
$$;
revoke execute on function public.create_client_property(text, text, text, public.property_type, text, text, public.agency_access_level) from public, anon;
grant execute on function public.create_client_property(text, text, text, public.property_type, text, text, public.agency_access_level) to authenticated;

-- ============================================================
-- Organización agencia
-- ============================================================
insert into public.organizations (kind, name, slug)
values ('agency', 'Full House', 'full-house');
