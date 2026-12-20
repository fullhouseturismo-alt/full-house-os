-- Día 14: motor de contacto completo y viaje del huésped.
-- Política: ocupación objetivo, umbral de presión, modo acelerado y margen esperado por hotel.
alter table public.contact_policies
  add column occupancy_target numeric not null default 0.70 check (occupancy_target > 0 and occupancy_target <= 1),
  add column pressure_threshold numeric not null default 6 check (pressure_threshold > 0),
  add column accelerated_minutes_per_day int check (accelerated_minutes_per_day between 1 and 1440),
  add column expected_margin_cents bigint check (expected_margin_cents >= 0),
  add column margin_currency text not null default 'ARS' check (margin_currency in ('ARS', 'USD'));

create index if not exists contact_log_guest_created_idx on public.contact_log (guest_id, created_at desc);
create index if not exists contact_log_property_created_idx on public.contact_log (property_id, created_at desc);

-- Viajes: de reserva, de cumpleaños o de aniversario de estadía. Cada corrida tiene una clave única
-- (la reserva, o el huésped y el año) para no inscribir dos veces.
alter table public.journeys
  add column kind text not null default 'reservation' check (kind in ('reservation', 'birthday', 'stay_anniversary'));

alter table public.journey_runs
  add column property_id uuid references public.properties(id) on delete cascade,
  add column run_key text,
  add column started_at timestamptz not null default now(),
  add column accelerated_minutes int check (accelerated_minutes between 1 and 1440),
  add column cancel_reason text;
create unique index journey_runs_key_idx on public.journey_runs (journey_id, run_key);
create index journey_runs_due_idx on public.journey_runs (status, next_run_at) where status in ('scheduled', 'running');
create index journey_runs_reservation_idx on public.journey_runs (reservation_id);

-- Plantillas de WhatsApp: el estado lo pone Meta. Desde el panel se escriben con la clave secreta, ya
-- revisado el permiso, para que nadie marque como aprobada una plantilla que Meta no aprobó.
alter table public.message_templates
  add column key text,
  add column examples jsonb not null default '[]'::jsonb,
  add column rejected_reason text,
  add column submitted_at timestamptz,
  add column last_synced_at timestamptz;
drop policy if exists message_templates_insert on public.message_templates;
drop policy if exists message_templates_update on public.message_templates;
drop policy if exists message_templates_delete on public.message_templates;

-- Fechas flojas: lo que propone la tarea diaria para aprobar con un toque.
create table public.gap_fill_proposals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  date_from date not null,
  date_to date not null,
  occupancy numeric not null,
  target numeric not null,
  free_nights int not null,
  season text,
  lever text,
  segment_id uuid references public.segments(id) on delete set null,
  campaign_id uuid references public.email_campaigns(id) on delete set null,
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'dismissed', 'expired')),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, date_from, date_to),
  check (date_to >= date_from)
);
alter table public.gap_fill_proposals enable row level security;
create policy gap_fill_proposals_select on public.gap_fill_proposals for select to authenticated
  using (public.can_read(org_id, 'marketing') and public.can_see_property(org_id, property_id));
create trigger gap_fill_proposals_updated_at before update on public.gap_fill_proposals
  for each row execute function public.set_updated_at();
create index gap_fill_proposals_property_idx on public.gap_fill_proposals (property_id, status, date_from);

-- Ocupación por día: unidades activas y unidades ocupadas (reservas o bloqueos activos).
create or replace function public.occupancy_by_day(p_property_id uuid, p_from date, p_to date)
returns table (day date, units int, sold int)
language sql stable security definer set search_path = '' as $$
  with d as (select generate_series(p_from, p_to, interval '1 day')::date as day),
  u as (select count(*)::int as n from public.units where property_id = p_property_id and active)
  select d.day, u.n,
    (select count(distinct ru.unit_id)::int from public.reservation_units ru
      where ru.property_id = p_property_id and ru.active and ru.stay @> d.day)
  from d, u
  where auth.role() = 'service_role' or exists (select 1 from public.properties p where p.id = p_property_id and public.can_read(p.org_id, 'marketing') and public.can_see_property(p.org_id, p.id))
  order by d.day;
$$;
revoke execute on function public.occupancy_by_day(uuid, date, date) from public, anon;
grant execute on function public.occupancy_by_day(uuid, date, date) to authenticated, service_role;
