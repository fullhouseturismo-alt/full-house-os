-- Día 13: email marketing. Un renglón por destinatario, segmentos que se calculan al momento,
-- bajas que ningún envío puede saltear y reservas que trajo cada campaña.

-- ---------------------------------------------------------------- dominio
alter table public.email_domains
  add column status text not null default 'pending' check (status in ('pending', 'verified', 'failed')),
  add column records jsonb not null default '[]'::jsonb,
  add column last_checked_at timestamptz,
  add column last_error text;
update public.email_domains set status = 'verified' where verified_at is not null;
-- Un dominio manda emails de un solo alojamiento.
create unique index email_domains_domain_idx on public.email_domains (lower(domain));

-- ---------------------------------------------------------------- campañas
alter table public.email_campaigns
  add column topic text not null default 'offers' check (topic in ('offers', 'news', 'events')),
  add column audience_size int,
  add column paused_reason text,
  add column is_demo boolean not null default false;
alter table public.email_campaigns drop constraint email_campaigns_status_check;
alter table public.email_campaigns add constraint email_campaigns_status_check
  check (status in ('draft', 'approval', 'scheduled', 'sending', 'paused', 'sent', 'cancelled'));
create index email_campaigns_property_idx on public.email_campaigns (property_id, status, scheduled_at);

-- ---------------------------------------------------------------- envíos
-- El id es la llave de los links del email (clic, baja, ver en el navegador): nadie lo puede adivinar.
create table public.email_sends (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  campaign_id uuid not null references public.email_campaigns (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  -- Ficha con la que entró a la campaña. No cambia si después se unen dos fichas.
  recipient_key uuid not null,
  contact_log_id uuid references public.contact_log (id) on delete set null,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'simulated', 'rejected', 'cancelled', 'failed')),
  reason text,
  not_before timestamptz not null default now(),
  claimed_at timestamptz,
  attempts int not null default 0,
  provider_id text unique,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  unsubscribed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, recipient_key)
);
create index email_sends_queue_idx on public.email_sends (campaign_id, status, not_before);
create index email_sends_guest_idx on public.email_sends (guest_id, sent_at desc);
create index email_sends_property_idx on public.email_sends (property_id, sent_at);
create index email_sends_org_idx on public.email_sends (org_id);
create index email_sends_log_idx on public.email_sends (contact_log_id);
select private.org_table('email_sends', 'marketing');

alter table public.email_events
  add column send_id uuid references public.email_sends (id) on delete cascade,
  add column external_id text unique;
create index email_events_send_idx on public.email_events (send_id, kind, at);

-- ---------------------------------------------------------------- preferencias
create table public.email_preferences (
  guest_id uuid primary key references public.guests (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  monthly boolean not null default false,
  muted_topics text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index email_preferences_org_idx on public.email_preferences (org_id);
select private.org_table('email_preferences', 'marketing');

-- ---------------------------------------------------------------- altas desde la web
create table public.email_signups (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  email text not null,
  first_name text,
  text_shown text not null,
  ip inet,
  status text not null default 'pending' check (status in ('pending', 'confirmed')),
  guest_id uuid references public.guests (id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index email_signups_property_idx on public.email_signups (property_id, lower(email), created_at desc);
create index email_signups_org_idx on public.email_signups (org_id);
create index email_signups_guest_idx on public.email_signups (guest_id);
select private.org_table('email_signups', 'marketing');

-- ---------------------------------------------------------------- bajas
-- Una baja, un rebote o una queja no se borran desde el panel. Solo las que cargó una persona a mano.
drop policy suppressions_update on public.suppressions;
drop policy suppressions_delete on public.suppressions;
create policy suppressions_delete on public.suppressions for delete to authenticated using (
  reason = 'manual' and public.can_read(org_id, 'business')
  and public.has_org_role(org_id, '{owner,manager,reception,sales,agency_admin}'::public.member_role[]));

-- Por qué no se le puede mandar marketing por email a un huésped (null: se puede). La baja vale para
-- la casilla: si hay dos fichas con el mismo email, alcanza con la baja de una.
create or replace function public.email_block_reason(p_guest_id uuid)
returns text language sql stable set search_path = '' as $$
  select case
    when g.email is null or g.email = '' or g.merged_into is not null then 'no_email'
    when exists (
      select 1 from public.suppressions s join public.guests o on o.id = s.guest_id
      where s.org_id = g.org_id and s.channel in ('email', 'all')
        and (o.id = g.id or lower(o.email) = lower(g.email))) then 'suppressed'
    when not coalesce((
      select c.granted from public.consents c
      where c.guest_id = g.id and c.kind = 'marketing_email'
      order by c.at desc, c.created_at desc limit 1), false) then 'no_consent'
  end
  from public.guests g where g.id = p_guest_id
$$;

-- ---------------------------------------------------------------- segmentos
-- Quiénes cumplen todas las reglas hoy. Una regla desconocida no la cumple nadie.
create or replace function public.segment_guests(p_property_id uuid, p_rules jsonb)
returns table (guest_id uuid, block_reason text) language sql stable set search_path = '' as $$
  with prop as (
    select p.id, p.org_id, p.currency, (now() at time zone p.timezone)::date as today
    from public.properties p where p.id = p_property_id
  ),
  rules as (
    select r ->> 'campo' as campo, r ->> 'valor' as valor
    from jsonb_array_elements(case when jsonb_typeof(p_rules) = 'array' then p_rules else '[]'::jsonb end) r
  ),
  res as materialized (
    select r.guest_id, r.check_in, r.check_out, r.status, r.adults, r.children, r.total_cents, r.currency
    from public.reservations r where r.property_id = p_property_id and r.guest_id is not null
  ),
  stays as materialized (
    select r.*,
      case when r.children > 0 then 'family' when r.adults = 2 then 'couple' when r.adults > 2 then 'group' else 'solo' end as party,
      case when extract(month from r.check_in) in (12, 1, 2) then 'summer'
           when extract(month from r.check_in) in (3, 4, 5) then 'autumn'
           when extract(month from r.check_in) in (6, 7, 8) then 'winter' else 'spring' end as season
    from res r where r.status in ('checked_in', 'checked_out')
  ),
  opps as materialized (
    select o.guest_id, o.occasion from public.opportunities o
    where o.property_id = p_property_id and o.guest_id is not null
  ),
  mails as materialized (
    select s.guest_id, s.sent_at, s.opened_at, s.clicked_at from public.email_sends s
    where s.property_id = p_property_id and s.status in ('sent', 'simulated')
  ),
  people as (
    select res.guest_id as id from res
    union select opps.guest_id from opps
    union select c.guest_id from public.conversations c where c.property_id = p_property_id and c.guest_id is not null
    union select e.guest_id from public.email_signups e where e.property_id = p_property_id and e.status = 'confirmed' and e.guest_id is not null
  )
  select g.id, public.email_block_reason(g.id)
  from people join public.guests g on g.id = people.id
  cross join prop
  where g.org_id = prop.org_id and g.merged_into is null
    -- Grupo y época se miran en una misma estadía: "parejas que vinieron en verano".
    and (not exists (select 1 from rules where campo in ('party', 'season'))
      or exists (
        select 1 from stays s where s.guest_id = g.id
          and not exists (select 1 from rules r where
            (r.campo = 'party' and s.party <> r.valor) or (r.campo = 'season' and s.season <> r.valor))))
    and not exists (
      select 1 from rules r where r.campo not in ('party', 'season') and not coalesce(case r.campo
        when 'stays_count' then (select count(*) from stays s where s.guest_id = g.id) >= r.valor::numeric
        when 'spend_cents' then (select sum(s.total_cents) from stays s where s.guest_id = g.id and s.currency = prop.currency) >= r.valor::numeric
        when 'months_since_stay' then (select max(s.check_out) from stays s where s.guest_id = g.id)
          <= prop.today - make_interval(months => r.valor::int)
        when 'no_future_booking' then not exists (
          select 1 from res where res.guest_id = g.id and res.status in ('confirmed', 'tentative') and res.check_in >= prop.today)
        when 'asked_not_booked' then exists (select 1 from opps where opps.guest_id = g.id) and not exists (
          select 1 from res where res.guest_id = g.id and res.status not in ('cancelled', 'no_show'))
        when 'occasion' then exists (
          select 1 from opps where opps.guest_id = g.id and opps.occasion ilike '%' || replace(replace(replace(r.valor, '\', '\\'), '%', '\%'), '_', '\_') || '%')
        when 'city' then lower(g.city) = lower(r.valor)
        when 'persona' then g.persona_id::text = r.valor
        when 'has_pets' then g.has_pets
        when 'email_opened' then exists (select 1 from mails m where m.guest_id = g.id and m.opened_at >= now() - make_interval(days => r.valor::int))
        when 'email_clicked' then exists (select 1 from mails m where m.guest_id = g.id and m.clicked_at >= now() - make_interval(days => r.valor::int))
        when 'email_ignored' then (select count(*) filter (where m.opened_at is null and m.clicked_at is null) = count(*) and count(*) >= r.valor::int
          from mails m where m.guest_id = g.id)
        else false end, false))
  order by g.id
$$;

-- ---------------------------------------------------------------- envío
-- Pasa la campaña a "enviando" y anota a quiénes les toca, una vez por casilla. Solo entra quien puede
-- recibir marketing en este momento.
create or replace function public.start_email_campaign(p_campaign_id uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_c public.email_campaigns;
  v_rules jsonb;
  v_total int;
  v_ok int;
begin
  update public.email_campaigns set status = 'sending', paused_reason = null
  where id = p_campaign_id and status = 'scheduled' and coalesce(scheduled_at, now()) <= now()
  returning * into v_c;
  if v_c.id is null then return null; end if;
  select s.definition -> 'reglas' into v_rules from public.segments s
  where s.id = v_c.segment_id and s.property_id = v_c.property_id;
  if v_rules is null then raise exception 'La campaña no tiene segmento' using errcode = '22023'; end if;

  create temp table if not exists pg_temp.campaign_people (guest_id uuid, block_reason text) on commit drop;
  truncate pg_temp.campaign_people;
  insert into pg_temp.campaign_people select sg.guest_id, sg.block_reason from public.segment_guests(v_c.property_id, v_rules) sg;
  insert into public.email_sends (org_id, property_id, campaign_id, guest_id, recipient_key)
  select distinct on (lower(g.email)) v_c.org_id, v_c.property_id, v_c.id, g.id, g.id
  from pg_temp.campaign_people cp join public.guests g on g.id = cp.guest_id
  where cp.block_reason is null
  order by lower(g.email), g.stays_count desc, g.id
  on conflict (campaign_id, recipient_key) do nothing;
  get diagnostics v_ok = row_count;
  select count(*) into v_total from pg_temp.campaign_people;
  update public.email_campaigns set audience_size = v_total where id = v_c.id;
  return v_ok;
end;
$$;

-- Toma los próximos envíos de una campaña. Antes saca a quien se dio de baja desde que empezó, y se lo
-- saltea aunque lo pida cualquier otro código: es la última puerta.
create or replace function public.claim_email_sends(p_campaign_id uuid, p_limit int)
returns setof public.email_sends language plpgsql security definer set search_path = '' as $$
begin
  update public.email_sends s set status = 'cancelled', reason = public.email_block_reason(s.guest_id)
  where s.campaign_id = p_campaign_id
    and (s.status = 'queued' or (s.status = 'sending' and s.claimed_at < now() - interval '15 minutes'))
    and public.email_block_reason(s.guest_id) is not null;
  return query
  update public.email_sends s set status = 'sending', claimed_at = now(), attempts = s.attempts + 1
  where s.id in (
    select q.id from public.email_sends q join public.email_campaigns c on c.id = q.campaign_id
    where q.campaign_id = p_campaign_id and c.status = 'sending'
      and ((q.status = 'queued' and q.not_before <= now())
        or (q.status = 'sending' and q.claimed_at < now() - interval '15 minutes'))
    order by q.created_at, q.id limit greatest(p_limit, 0) for update of q skip locked)
  returning s.*;
end;
$$;

-- Cuánto se mandó hoy y cuántos días lleva mandando, para subir el volumen de a poco.
create or replace function public.email_usage(p_property_id uuid)
returns table (sent_today int, send_days int, account_today int)
language sql stable security definer set search_path = '' as $$
  with z as (select timezone as tz from public.properties where id = p_property_id)
  select
    (count(*) filter (where s.property_id = p_property_id and (s.sent_at at time zone z.tz)::date = (now() at time zone z.tz)::date))::int,
    (count(distinct (s.sent_at at time zone z.tz)::date) filter (
      where s.property_id = p_property_id and (s.sent_at at time zone z.tz)::date < (now() at time zone z.tz)::date))::int,
    (count(*) filter (where s.sent_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'))::int
  from z left join public.email_sends s on s.status = 'sent' and s.provider_id is not null
    and (s.property_id = p_property_id or s.sent_at >= now() - interval '2 days')
  group by z.tz
$$;

-- ---------------------------------------------------------------- resultados
-- Reservas que trajo el email: directa, en pie, con seña acreditada y hecha hasta 30 días después de un
-- clic. Es de la última campaña en la que hizo clic. VERIFICADO si reservó entrando por ese link; PROXY
-- si hizo clic y después reservó por otro camino; HIPÓTESIS si el pago es de prueba.
create view analytics.v_email_bookings with (security_invoker = true) as
select distinct on (r.id)
  r.id as reservation_id, r.org_id, r.property_id, s.campaign_id, s.id as send_id, r.total_cents, r.currency,
  e.at as clicked_at, r.created_at as booked_at,
  case when not pay.real_payment then 'hypothesis'::public.confidence
       when q.attribution #>> '{utm,utm_content}' = s.id::text then 'verified'::public.confidence
       else 'proxy'::public.confidence end as confidence
from public.reservations r
join lateral (
  select bool_or(coalesce(p.provider_payment_id, '') not like 'mock-%') as real_payment
  from public.payments p where p.reservation_id = r.id and p.status = 'approved' and p.amount_cents > 0
  having count(*) > 0
) pay on true
left join public.quotes q on q.id = r.quote_id
join public.email_sends s on s.property_id = r.property_id
  and (s.guest_id = r.guest_id or s.id::text = q.attribution #>> '{utm,utm_content}')
join public.email_events e on e.send_id = s.id and e.kind = 'clicked'
  and e.at <= r.created_at and e.at >= r.created_at - interval '30 days'
where r.status in ('confirmed', 'checked_in', 'checked_out') and r.channel::text like 'direct%'
order by r.id, e.at desc, s.id;
grant select on analytics.v_email_bookings to authenticated, service_role;

create or replace function public.email_campaign_stats(p_property_id uuid)
returns table (
  campaign_id uuid, recipients int, pending int, sent int, simulated int, rejected int, failed int,
  delivered int, opened int, clicked int, bounced int, complained int, unsubscribed int,
  bookings int, revenue_ars_cents bigint, revenue_usd_cents bigint, verified_bookings int, real_bookings int
) language sql stable set search_path = '' as $$
  select c.id, count(s.id)::int,
    (count(*) filter (where s.status in ('queued', 'sending')))::int,
    (count(*) filter (where s.status = 'sent'))::int,
    (count(*) filter (where s.status = 'simulated'))::int,
    (count(*) filter (where s.status in ('rejected', 'cancelled')))::int,
    (count(*) filter (where s.status = 'failed'))::int,
    count(s.delivered_at)::int, count(s.opened_at)::int, count(s.clicked_at)::int, count(s.bounced_at)::int,
    count(s.complained_at)::int, count(s.unsubscribed_at)::int,
    coalesce(max(b.n), 0)::int, coalesce(max(b.ars), 0)::bigint, coalesce(max(b.usd), 0)::bigint,
    coalesce(max(b.verified), 0)::int, coalesce(max(b.paid_for_real), 0)::int
  from public.email_campaigns c
  left join public.email_sends s on s.campaign_id = c.id
  left join lateral (
    select count(*) as n, sum(v.total_cents) filter (where v.currency = 'ARS') as ars,
      sum(v.total_cents) filter (where v.currency = 'USD') as usd,
      count(*) filter (where v.confidence = 'verified') as verified,
      count(*) filter (where v.confidence <> 'hypothesis') as paid_for_real
    from analytics.v_email_bookings v where v.campaign_id = c.id and v.property_id = c.property_id
  ) b on true
  where c.property_id = p_property_id
  group by c.id
  order by c.id
$$;

revoke execute on function public.email_block_reason(uuid), public.segment_guests(uuid, jsonb),
  public.start_email_campaign(uuid), public.claim_email_sends(uuid, int), public.email_usage(uuid),
  public.email_campaign_stats(uuid) from public, anon, authenticated;
grant execute on function public.email_block_reason(uuid), public.segment_guests(uuid, jsonb),
  public.email_campaign_stats(uuid) to authenticated, service_role;
grant execute on function public.start_email_campaign(uuid), public.claim_email_sends(uuid, int),
  public.email_usage(uuid) to service_role;

-- ---------------------------------------------------------------- unir fichas
create or replace function public.merge_guests(p_primary uuid, p_secondary uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_org2 uuid;
  v_secondary public.guests;
  r record;
begin
  select org_id into v_org from public.guests where id = p_primary and merged_into is null;
  select * into v_secondary from public.guests where id = p_secondary and merged_into is null;
  v_org2 := v_secondary.org_id;
  if v_org is null or v_org2 is null or v_org <> v_org2 or p_primary = p_secondary then
    raise exception 'No se pueden unir estas fichas' using errcode = '22023';
  end if;
  if not public.has_org_role(v_org, array['owner', 'manager', 'reception', 'sales', 'agency_admin']::public.member_role[]) then
    raise exception 'Sin permiso para unir fichas' using errcode = '42501';
  end if;

  -- Lo que es uno solo por huésped: vale lo más restrictivo de las dos fichas.
  insert into public.email_preferences (guest_id, org_id, monthly, muted_topics)
  select p_primary, v_org, s.monthly, s.muted_topics from public.email_preferences s where s.guest_id = p_secondary
  on conflict (guest_id) do update set
    monthly = public.email_preferences.monthly or excluded.monthly,
    muted_topics = (select array(select distinct unnest(public.email_preferences.muted_topics || excluded.muted_topics)));
  delete from public.email_preferences where guest_id = p_secondary;
  delete from public.retargeting_members m where m.guest_id = p_secondary
    and exists (select 1 from public.retargeting_members x where x.guest_id = p_primary and x.audience_id = m.audience_id);

  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'public.guests'::regclass
  loop
    execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_primary, p_secondary;
  end loop;

  update public.guests g set
    first_name = coalesce(g.first_name, v_secondary.first_name),
    last_name = coalesce(g.last_name, v_secondary.last_name),
    display_name = coalesce(g.display_name, v_secondary.display_name),
    email = coalesce(g.email, v_secondary.email),
    phone_e164 = coalesce(g.phone_e164, v_secondary.phone_e164),
    city = coalesce(g.city, v_secondary.city),
    country = coalesce(g.country, v_secondary.country),
    birthday = coalesce(g.birthday, v_secondary.birthday),
    tags = (select array(select distinct unnest(g.tags || v_secondary.tags))),
    first_seen_at = least(g.first_seen_at, v_secondary.first_seen_at),
    last_seen_at = greatest(g.last_seen_at, v_secondary.last_seen_at),
    lifetime_value_cents = coalesce((
      select sum(total_cents) from public.reservations
      where guest_id = p_primary and status in ('confirmed', 'checked_in', 'checked_out')), 0),
    stays_count = (select count(*) from public.reservations where guest_id = p_primary and status = 'checked_out')
  where g.id = p_primary;

  -- La fila de la secundaria apunta a la primaria (por el bucle de arriba ya quedó merged_into).
  update public.guests set merged_into = p_primary, lifetime_value_cents = 0, stays_count = 0
  where id = p_secondary;

  insert into public.audit_log (org_id, user_id, action, entity, entity_id, diff)
  values (v_org, auth.uid(), 'guest.merge', 'guests', p_primary,
    jsonb_build_object('merged_guest_id', p_secondary, 'merged_name', v_secondary.display_name));
end;
$$;

-- ---------------------------------------------------------------- demo
-- Los segmentos de la demo pasan al formato de reglas que usa la pantalla.
update public.segments set definition = jsonb_build_object('reglas', case name
  when 'Familias que ya vinieron' then '[{"campo":"party","valor":"family"}]'::jsonb
  when 'Consultaron y no reservaron' then '[{"campo":"asked_not_booked","valor":"true"}]'::jsonb
  else '[]'::jsonb end)
where property_id in (select id from public.properties where is_demo);
update public.email_campaigns set is_demo = true
where property_id in (select id from public.properties where is_demo);
insert into public.email_sends (org_id, property_id, campaign_id, guest_id, recipient_key, status, sent_at,
  delivered_at, opened_at, clicked_at, bounced_at, complained_at, unsubscribed_at, created_at)
select c.org_id, c.property_id, c.id, e.guest_id, e.guest_id, 'sent', min(e.at) filter (where e.kind = 'sent'),
  min(e.at) filter (where e.kind = 'delivered'), min(e.at) filter (where e.kind = 'opened'),
  min(e.at) filter (where e.kind = 'clicked'), min(e.at) filter (where e.kind = 'bounced'),
  min(e.at) filter (where e.kind = 'complained'), min(e.at) filter (where e.kind = 'unsubscribed'), min(e.at)
from public.email_events e join public.email_campaigns c on c.id = e.campaign_id
where c.is_demo and e.guest_id is not null
group by c.org_id, c.property_id, c.id, e.guest_id;
update public.email_events e set send_id = s.id from public.email_sends s
where s.campaign_id = e.campaign_id and s.guest_id = e.guest_id;
update public.email_campaigns c set audience_size = (select count(*) from public.email_sends s where s.campaign_id = c.id)
where c.is_demo;
