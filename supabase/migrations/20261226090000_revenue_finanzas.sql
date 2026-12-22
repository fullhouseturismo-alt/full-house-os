-- Día 17: números de revenue y finanzas. Comisión real por canal, costos por mes, ocupación de
-- equilibrio, caja proyectada y plata en la mesa, con la definición de docs/METRICAS.md.

-- ---------- Tablas ----------

-- Comisión que cobra cada OTA, desde una fecha. Sin canal: la comisión de referencia para calcular lo
-- que se ahorra con una reserva directa.
create table public.channel_commissions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  channel public.booking_channel,
  pct numeric(5, 2) not null check (pct >= 0 and pct < 100),
  valid_from date not null default '2000-01-01',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (property_id, channel, valid_from)
);
select private.org_table('channel_commissions', 'management',
  array['owner', 'manager', 'agency_admin']::public.member_role[]);

-- Fechas que mueven la demanda y no salen de los feriados: fiestas, recitales, congresos, puentes.
create table public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 80),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on and ends_on - starts_on <= 60),
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index calendar_events_property_idx on public.calendar_events (property_id, starts_on);
select private.org_table('calendar_events', 'management',
  array['owner', 'manager', 'agency_admin']::public.member_role[]);

-- Sugerencias de tarifa: solo suben. Las decide una persona.
create table public.rate_suggestions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_type_id uuid not null references public.unit_types (id) on delete cascade,
  date_from date not null,
  date_to date not null check (date_to >= date_from),
  pct numeric(5, 2) not null check (pct > 0 and pct <= 30),
  reasons jsonb not null default '[]',
  price_from_cents bigint,
  price_to_cents bigint,
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'dismissed', 'expired')),
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index rate_suggestions_property_idx on public.rate_suggestions (property_id, status, date_from);
select private.org_table('rate_suggestions', 'management');

-- Informe semanal, uno por alojamiento y semana.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  period_from date not null,
  period_to date not null,
  facts jsonb not null,
  owner_text jsonb not null,
  technical_text jsonb not null,
  written_by text not null default 'ai' check (written_by in ('ai', 'template')),
  email_status text,
  whatsapp_status text,
  sent_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, period_from)
);
select private.org_table('reports', 'management');

-- Lo que alguien decidió sobre un aviso: silenciarlo unos días, y si ya se mandó por WhatsApp.
create table public.alert_states (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  key text not null,
  snoozed_until timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, key)
);
select private.org_table('alert_states', 'management',
  array['owner', 'manager', 'agency_admin']::public.member_role[]);

-- Preguntas al copiloto, con la consulta que corrió. Cada uno ve las suyas.
create table public.copilot_questions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  user_id uuid references auth.users (id) on delete cascade,
  question text not null,
  answer jsonb not null,
  queries jsonb not null default '[]',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index copilot_questions_user_idx on public.copilot_questions (property_id, user_id, created_at desc);
select private.org_table('copilot_questions', 'management');
create policy copilot_questions_own on public.copilot_questions as restrictive for select to authenticated
  using (user_id = (select auth.uid()));

alter table public.personas add column cluster_key text;
create unique index personas_cluster_key on public.personas (property_id, cluster_key) where cluster_key is not null;

-- Quien tiene permiso en un solo alojamiento no ve los números de los demás de su organización.
do $$
declare t text;
begin
  foreach t in array array['channel_commissions', 'calendar_events', 'rate_suggestions', 'reports',
    'alert_states', 'copilot_questions', 'costs', 'kpi_daily', 'budgets'] loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (property_id is null or property_id in (select public.my_property_ids_as(array[''owner'', ''manager'']::public.member_role[])))',
      t || '_property', t);
  end loop;
end $$;

-- ---------- Vistas ----------

-- Lo que deja cada reserva vendida. La comisión sale del contrato cargado por el hotel que regía el día
-- en que se hizo la reserva; si no hay contrato, del porcentaje que trajo la reserva (HIPOTESIS).
create view analytics.v_reservation_economics with (security_invoker = true) as
select
  r.org_id, r.property_id, r.id as reservation_id, r.unit_type_id, r.channel, r.currency,
  r.status, r.check_in, r.check_out, r.nights, r.adults, r.children,
  (r.created_at at time zone p.timezone)::date as booked_on,
  k.is_direct, k.is_ota,
  case when r.children > 0 then 'familias' when r.adults <= 1 then 'solos'
    when r.adults = 2 then 'parejas' else 'amigos' end as segment,
  r.room_revenue_cents, r.extras_revenue_cents, r.total_cents,
  c.pct as commission_pct,
  round(r.total_cents * c.pct / 100)::bigint as commission_cents,
  coalesce(f.fee_cents, 0)::bigint as payment_fee_cents,
  (r.total_cents - round(r.total_cents * c.pct / 100) - coalesce(f.fee_cents, 0))::bigint as net_cents,
  case when k.is_direct then round(r.total_cents * coalesce(ref.pct, 15) / 100)::bigint else 0 end
    as commission_avoided_cents,
  case when not k.is_ota or contract.pct is not null then 'verified' else 'hypothesis' end::public.confidence
    as commission_confidence,
  case when ref.pct is not null then 'verified' else 'proxy' end::public.confidence as avoided_confidence
from public.reservations r
join public.properties p on p.id = r.property_id
cross join lateral (
  select r.channel::text like 'direct\_%' as is_direct,
    r.channel in ('booking', 'airbnb', 'expedia', 'despegar', 'agoda', 'hostelworld') as is_ota
) k
left join lateral (
  select x.pct from public.channel_commissions x
  where x.property_id = r.property_id and x.channel = r.channel
    and x.valid_from <= (r.created_at at time zone p.timezone)::date
  order by x.valid_from desc limit 1
) contract on true
left join lateral (
  select x.pct from public.channel_commissions x
  where x.property_id = r.property_id and x.channel is null
    and x.valid_from <= (r.created_at at time zone p.timezone)::date
  order by x.valid_from desc limit 1
) ref on true
cross join lateral (
  select coalesce(contract.pct, r.ota_commission_pct, 0) as pct
) c
left join lateral (
  select sum(y.fee_cents) as fee_cents from public.payments y
  where y.reservation_id = r.id and y.status = 'approved'
) f on true
where r.status in ('confirmed', 'checked_in', 'checked_out');

create or replace view analytics.v_reservation_nights with (security_invoker = true) as
select
  r.org_id, r.property_id, r.reservation_id, r.unit_type_id, r.channel, r.currency,
  n::date as night,
  r.room_revenue_cents::numeric / r.nights as room_revenue_cents,
  r.extras_revenue_cents::numeric / r.nights as extras_revenue_cents,
  r.commission_cents::numeric / r.nights as commission_cents,
  r.payment_fee_cents::numeric / r.nights as payment_fee_cents,
  r.commission_confidence
from analytics.v_reservation_economics r
cross join generate_series(r.check_in, r.check_out - 1, interval '1 day') n;

-- Las reservas en otra moneda cuentan como noches, pero su plata no se suma a la del alojamiento.
-- Reservas directas y de OTA van el día en que se hicieron; comisiones, el día de llegada.
create or replace view analytics.v_kpi_daily with (security_invoker = true) as
with days as (
  select p.org_id, p.id as property_id, p.currency, d::date as date
  from public.properties p
  cross join generate_series(current_date - 365, current_date + 365, interval '1 day') d
),
capacity as (
  select property_id, count(*) filter (where active) as units from public.units group by property_id
),
out_of_service as (
  select b.property_id, n::date as date, count(*) as units
  from public.inventory_blocks b
  cross join generate_series(b.starts_on, b.ends_on - 1, interval '1 day') n
  where b.source = 'maintenance'
  group by 1, 2
),
sold as (
  select property_id, currency, night as date, count(*) as nights,
    sum(room_revenue_cents) as room, sum(extras_revenue_cents) as extras
  from analytics.v_reservation_nights
  group by 1, 2, 3
),
sold_all as (
  select property_id, date, sum(nights) as nights from sold group by 1, 2
),
booked as (
  select property_id, booked_on as date,
    count(*) filter (where is_direct) as direct_bookings, count(*) filter (where is_ota) as ota_bookings
  from analytics.v_reservation_economics group by 1, 2
),
fees as (
  select property_id, currency, check_in as date, sum(commission_cents) as commission,
    sum(commission_avoided_cents) as commission_avoided,
    max(commission_confidence) as commission_confidence, max(avoided_confidence) as avoided_confidence
  from analytics.v_reservation_economics group by 1, 2, 3
),
spend as (
  select a.property_id, a.currency, i.date, sum(i.spend_cents) as spend
  from public.ad_insights_daily i join public.ad_accounts a on a.id = i.ad_account_id
  where i.level = 'campaign'
  group by 1, 2, 3
)
select
  d.org_id, d.property_id, d.date, d.currency,
  greatest(coalesce(c.units, 0) - coalesce(o.units, 0), 0)::int as units_available,
  coalesce(sa.nights, 0)::int as units_sold,
  round(coalesce(s.room, 0))::bigint as room_revenue_cents,
  round(coalesce(s.extras, 0))::bigint as extras_revenue_cents,
  case when coalesce(s.nights, 0) > 0 then round(s.room / s.nights)::bigint end as adr_cents,
  case when coalesce(c.units, 0) - coalesce(o.units, 0) > 0
    then round(coalesce(sa.nights, 0)::numeric / (c.units - coalesce(o.units, 0)), 4) end as occupancy,
  case when coalesce(c.units, 0) - coalesce(o.units, 0) > 0
    then round(coalesce(s.room, 0) / (c.units - coalesce(o.units, 0)))::bigint end as revpar_cents,
  case when coalesce(c.units, 0) - coalesce(o.units, 0) > 0
    then round((coalesce(s.room, 0) + coalesce(s.extras, 0)) / (c.units - coalesce(o.units, 0)))::bigint end as trevpar_cents,
  coalesce(sp.spend, 0)::bigint as ad_spend_cents,
  coalesce(b.direct_bookings, 0)::int as direct_bookings,
  coalesce(b.ota_bookings, 0)::int as ota_bookings,
  coalesce(fe.commission, 0)::bigint as commission_cents,
  coalesce(fe.commission_avoided, 0)::bigint as commission_avoided_cents,
  'verified'::public.confidence as occupancy_confidence,
  coalesce(fe.commission_confidence, 'verified') as commission_confidence,
  coalesce(fe.avoided_confidence, 'verified') as commission_avoided_confidence,
  coalesce(s.nights, 0)::int as units_sold_in_currency
from days d
left join capacity c on c.property_id = d.property_id
left join out_of_service o on o.property_id = d.property_id and o.date = d.date
left join sold s on s.property_id = d.property_id and s.currency = d.currency and s.date = d.date
left join sold_all sa on sa.property_id = d.property_id and sa.date = d.date
left join booked b on b.property_id = d.property_id and b.date = d.date
left join fees fe on fe.property_id = d.property_id and fe.currency = d.currency and fe.date = d.date
left join spend sp on sp.property_id = d.property_id and sp.currency = d.currency and sp.date = d.date;

create or replace view analytics.v_channel_economics with (security_invoker = true) as
select
  org_id, property_id, date_trunc('month', check_in)::date as month, channel, currency,
  count(*)::int as reservations,
  sum(nights)::int as nights,
  sum(total_cents)::bigint as total_cents,
  sum(commission_cents)::bigint as commission_cents,
  sum(payment_fee_cents)::bigint as payment_fee_cents,
  sum(net_cents)::bigint as net_cents,
  max(commission_confidence) as commission_confidence
from analytics.v_reservation_economics
group by 1, 2, 3, 4, 5;

-- Costos de cada mes. Un costo que se repite sigue corriendo con su último monto hasta que alguien
-- cargue el del mes o deje de repetirlo: esos meses van marcados como estimados.
create view analytics.v_costs_monthly with (security_invoker = true) as
with m as (
  select generate_series(date_trunc('month', current_date) - interval '12 months',
    date_trunc('month', current_date) + interval '3 months', interval '1 month')::date as month
),
names as (
  select distinct org_id, property_id, category, name, currency from public.costs
)
select
  n.org_id, n.property_id, m.month, n.category, n.name, n.currency,
  case when n.category = 'variable' then 'variable' else 'fixed' end as kind,
  coalesce(own.amount_cents, last.amount_cents)::bigint as amount_cents,
  own.amount_cents is null as estimated
from names n
cross join m
left join lateral (
  select sum(c.amount_cents) as amount_cents from public.costs c
  where c.org_id = n.org_id and c.property_id is not distinct from n.property_id
    and c.category = n.category and c.name = n.name and c.currency = n.currency and c.period_month = m.month
) own on true
left join lateral (
  select c.amount_cents, c.recurring from public.costs c
  where c.org_id = n.org_id and c.property_id is not distinct from n.property_id
    and c.category = n.category and c.name = n.name and c.currency = n.currency and c.period_month < m.month
  order by c.period_month desc limit 1
) last on true
where own.amount_cents is not null or last.recurring;

-- Mes completo: noches, ingreso, costos y ocupación de equilibrio.
-- Margen por noche = (alojamiento + extras - comisión - costo de cobro - costos variables) / noches vendidas.
create view analytics.v_months with (security_invoker = true) as
with k as (
  select org_id, property_id, currency, date_trunc('month', date)::date as month,
    sum(units_available)::int as nights_available, sum(units_sold)::int as nights_sold,
    sum(units_sold_in_currency)::int as nights_in_currency,
    sum(room_revenue_cents)::bigint as room_revenue_cents, sum(extras_revenue_cents)::bigint as extras_revenue_cents,
    sum(ad_spend_cents)::bigint as ad_spend_cents
  from analytics.v_kpi_daily
  where date >= (date_trunc('month', current_date) - interval '11 months')::date
    and date < (date_trunc('month', current_date) + interval '4 months')::date
  group by 1, 2, 3, 4
),
n as (
  select property_id, currency, date_trunc('month', night)::date as month,
    round(sum(commission_cents))::bigint as commission_cents, round(sum(payment_fee_cents))::bigint as payment_fee_cents,
    max(commission_confidence) as commission_confidence
  from analytics.v_reservation_nights group by 1, 2, 3
),
c as (
  select property_id, currency, month,
    coalesce(sum(amount_cents) filter (where kind = 'fixed'), 0)::bigint as fixed_cents,
    coalesce(sum(amount_cents) filter (where kind = 'variable'), 0)::bigint as variable_cents,
    bool_or(kind = 'fixed') and bool_or(kind = 'variable') and not bool_or(estimated) as complete
  from analytics.v_costs_monthly where property_id is not null group by 1, 2, 3
),
j as (
  select k.*, coalesce(n.commission_cents, 0) as commission_cents, coalesce(n.payment_fee_cents, 0) as payment_fee_cents,
    c.fixed_cents, c.variable_cents, coalesce(c.complete, false) as costs_complete,
    coalesce(n.commission_confidence, 'verified') as commission_confidence,
    case when k.nights_in_currency > 0 and c.fixed_cents is not null then
      (k.room_revenue_cents + k.extras_revenue_cents - coalesce(n.commission_cents, 0)
        - coalesce(n.payment_fee_cents, 0) - c.variable_cents)::numeric / k.nights_in_currency end as margin
  from k
  left join n on n.property_id = k.property_id and n.currency = k.currency and n.month = k.month
  left join c on c.property_id = k.property_id and c.currency = k.currency and c.month = k.month
)
select
  org_id, property_id, currency, month, nights_available, nights_sold, nights_in_currency,
  case when nights_available > 0 then round(nights_sold::numeric / nights_available, 4) end as occupancy,
  room_revenue_cents, extras_revenue_cents, ad_spend_cents, commission_cents, payment_fee_cents,
  case when nights_in_currency > 0 then round(room_revenue_cents::numeric / nights_in_currency)::bigint end as adr_cents,
  case when nights_available > 0 then round(room_revenue_cents::numeric / nights_available)::bigint end as revpar_cents,
  case when nights_available > 0 then round((room_revenue_cents + extras_revenue_cents)::numeric / nights_available)::bigint end as trevpar_cents,
  fixed_cents, variable_cents, costs_complete,
  round(margin)::bigint as margin_per_night_cents,
  case when fixed_cents > 0 and margin > 0 and nights_available > 0
    then round(fixed_cents / (margin * nights_available), 4) end as break_even_occupancy,
  case when costs_complete and month < date_trunc('month', current_date) then commission_confidence
    else 'hypothesis' end::public.confidence as break_even_confidence,
  commission_confidence
from j;

-- Caja proyectada: lo ya cobrado de estadías que vienen y lo que falta cobrar. Las reservas sin confirmar
-- no cuentan. Lo que deben los que ya están alojados entra en todas las ventanas.
create or replace view analytics.v_cash_projection with (security_invoker = true) as
select
  org_id, property_id, currency,
  coalesce(sum(paid_cents) filter (where check_in > current_date), 0)::bigint as deposits_held_cents,
  coalesce(sum(greatest(balance_cents, 0)) filter (where check_in <= current_date + 30), 0)::bigint as due_30d_cents,
  coalesce(sum(greatest(balance_cents, 0)) filter (where check_in <= current_date + 60), 0)::bigint as due_60d_cents,
  coalesce(sum(greatest(balance_cents, 0)) filter (where check_in <= current_date + 90), 0)::bigint as due_90d_cents,
  coalesce(sum(paid_cents) filter (where check_in > current_date and check_in <= current_date + 30), 0)::bigint as deposits_30d_cents,
  coalesce(sum(paid_cents) filter (where check_in > current_date and check_in <= current_date + 60), 0)::bigint as deposits_60d_cents,
  coalesce(sum(paid_cents) filter (where check_in > current_date and check_in <= current_date + 90), 0)::bigint as deposits_90d_cents
from public.reservations
where status = 'checked_in' or (status = 'confirmed' and check_in >= current_date)
group by 1, 2, 3;

-- Plata en la mesa: la última cotización vencida sin seña de cada oportunidad (igual que la pantalla).
create view analytics.v_money_on_table with (security_invoker = true) as
select distinct on (coalesce(q.opportunity_id, q.id))
  q.org_id, q.property_id, q.id as quote_id, q.opportunity_id, q.currency, q.total_cents,
  coalesce(q.expired_at, q.valid_until) as expired_at
from public.quotes q
where q.status <> 'paid' and q.paid_at is null
  and (q.status = 'expired' or q.valid_until <= now())
  and coalesce(q.expired_at, q.valid_until) is not null
  and not exists (
    select 1 from public.quotes x
    where x.opportunity_id = q.opportunity_id and (x.paid_at is not null or x.status = 'paid'))
order by coalesce(q.opportunity_id, q.id), q.created_at desc;

create or replace view analytics.v_funnel with (security_invoker = true) as
with conv as (
  select c.property_id, date_trunc('month', c.created_at at time zone p.timezone)::date as month, count(*) as inquiries
  from public.conversations c join public.properties p on p.id = c.property_id group by 1, 2
),
opp as (
  select o.org_id, o.property_id, date_trunc('month', o.created_at at time zone p.timezone)::date as month,
    count(*) filter (where o.qualified_at is not null) as qualified,
    count(*) filter (where o.quoted_at is not null) as quoted,
    count(*) filter (where o.won_at is not null) as deposits,
    count(*) filter (where o.stage = 'lost') as lost
  from public.opportunities o join public.properties p on p.id = o.property_id group by 1, 2, 3
),
lost as (
  select t.property_id, date_trunc('month', t.expired_at at time zone p.timezone)::date as month, sum(t.total_cents) as cents
  from analytics.v_money_on_table t
  join public.properties p on p.id = t.property_id and p.currency = t.currency group by 1, 2
)
select
  p.org_id, p.id as property_id, m.month,
  coalesce(c.inquiries, 0)::int as inquiries,
  coalesce(o.qualified, 0)::int as qualified,
  coalesce(o.quoted, 0)::int as quoted,
  coalesce(o.deposits, 0)::int as deposits,
  coalesce(o.lost, 0)::int as lost,
  case when coalesce(o.qualified, 0) > 0 then round(o.quoted::numeric / o.qualified, 4) end as quote_rate,
  case when coalesce(o.quoted, 0) > 0 then round(o.deposits::numeric / o.quoted, 4) end as deposit_rate,
  coalesce(l.cents, 0)::bigint as money_on_table_cents
from public.properties p
join (select property_id, month from conv union select property_id, month from opp union select property_id, month from lost) m
  on m.property_id = p.id
left join conv c on c.property_id = p.id and c.month = m.month
left join opp o on o.property_id = p.id and o.month = m.month
left join lost l on l.property_id = p.id and l.month = m.month;

-- Los borradores que nadie mandó no son una respuesta.
create or replace view analytics.v_response_times with (security_invoker = true) as
with sent as (
  select conversation_id, direction, sender_type, sent_at from public.messages
  where draft_status is null or draft_status in ('approved', 'edited')
),
first_in as (
  select conversation_id, min(sent_at) as at from sent where direction = 'in' group by 1
),
first_out as (
  select distinct on (s.conversation_id) s.conversation_id, s.sent_at as at, s.sender_type
  from sent s join first_in i on i.conversation_id = s.conversation_id
  where s.direction = 'out' and s.sent_at >= i.at
  order by s.conversation_id, s.sent_at
)
select
  c.org_id, c.property_id, c.id as conversation_id, c.channel,
  fi.at as first_inbound_at, fo.at as first_response_at, fo.sender_type as first_responder,
  extract(epoch from fo.at - fi.at)::int as seconds_to_first_response,
  extract(hour from fi.at at time zone p.timezone)::int as inbound_hour
from public.conversations c
join public.properties p on p.id = c.property_id
join first_in fi on fi.conversation_id = c.id
left join first_out fo on fo.conversation_id = c.id;

-- Extras por tipo de huésped y mes de llegada (estadías que ya empezaron).
create view analytics.v_extras_by_segment with (security_invoker = true) as
select
  e.org_id, e.property_id, date_trunc('month', e.check_in)::date as month, e.segment, e.currency,
  count(*)::int as stays,
  count(*) filter (where e.extras_revenue_cents > 0)::int as stays_with_extras,
  sum(e.nights)::int as nights,
  sum(e.extras_revenue_cents)::bigint as extras_cents,
  sum(e.room_revenue_cents)::bigint as room_cents
from analytics.v_reservation_economics e
where e.status in ('checked_in', 'checked_out')
group by 1, 2, 3, 4, 5;

-- Señas que cerró el asistente: cotizaciones que hizo él y se pagaron.
create view analytics.v_assistant_deposits with (security_invoker = true) as
select
  q.org_id, q.property_id, q.id as quote_id, (q.paid_at at time zone p.timezone)::date as paid_on, q.currency,
  coalesce(pay.cents, q.deposit_cents)::bigint as deposit_cents, q.total_cents,
  case when pay.real then 'verified' else 'hypothesis' end::public.confidence as confidence
from public.quotes q
join public.properties p on p.id = q.property_id
left join lateral (
  select sum(y.amount_cents) as cents, bool_and(coalesce(y.provider_payment_id, '') not like 'mock-%') as real
  from public.payments y where y.quote_id = q.id and y.status = 'approved' and y.amount_cents > 0
) pay on true
where q.created_by_type = 'ai' and q.paid_at is not null;

grant select on all tables in schema analytics to authenticated, service_role;
