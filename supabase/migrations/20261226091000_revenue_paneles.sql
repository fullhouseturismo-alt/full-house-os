-- Día 17: lecturas para los paneles, las sugerencias de tarifa, los avisos y las personas. Leen las
-- vistas de analytics de un solo alojamiento, después de revisar que quien pide pueda ver su plata.

create function private.check_finance(p_property_id uuid) returns void
language plpgsql stable security definer set search_path to '' as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return; end if;
  if not exists (
    select 1 from public.properties p
    where p.id = p_property_id and public.can_read(p.org_id, 'management')
      and p.id in (select public.my_property_ids_as(array['owner', 'manager']::public.member_role[]))
  ) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
end;
$$;

-- Todo lo de un período (días inclusive), para comparar uno con otro.
create function public.revenue_panel(p_property_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v jsonb; p public.properties;
begin
  perform private.check_finance(p_property_id);
  select * into p from public.properties where id = p_property_id;
  select jsonb_build_object(
    'currency', p.currency,
    'stay', (select jsonb_build_object(
        'available', coalesce(sum(units_available), 0), 'sold', coalesce(sum(units_sold), 0),
        'sold_in_currency', coalesce(sum(units_sold_in_currency), 0),
        'room', coalesce(sum(room_revenue_cents), 0), 'extras', coalesce(sum(extras_revenue_cents), 0),
        'ad_spend', coalesce(sum(ad_spend_cents), 0),
        'direct', coalesce(sum(direct_bookings), 0), 'ota', coalesce(sum(ota_bookings), 0))
      from analytics.v_kpi_daily where property_id = p_property_id and date between p_from and p_to),
    'channels', coalesce((select jsonb_agg(x order by x.net desc) from (
        select channel, currency, count(*) as reservations, sum(nights) as nights, sum(total_cents) as total,
          sum(commission_cents) as commission, sum(payment_fee_cents) as fee, sum(net_cents) as net,
          max(commission_confidence) as confidence
        from analytics.v_reservation_economics
        where property_id = p_property_id and check_in between p_from and p_to group by 1, 2) x), '[]'),
    'avoided', (select jsonb_build_object('cents', coalesce(sum(commission_avoided_cents), 0),
        'reservations', count(*), 'confidence', coalesce(max(avoided_confidence), 'proxy'))
      from analytics.v_reservation_economics
      where property_id = p_property_id and is_direct and currency = p.currency and check_in between p_from and p_to),
    'funnel', jsonb_build_object(
      'inquiries', (select count(*) from public.conversations c where c.property_id = p_property_id
        and (c.created_at at time zone p.timezone)::date between p_from and p_to),
      'stages', (select jsonb_build_object('qualified', count(*) filter (where qualified_at is not null),
          'quoted', count(*) filter (where quoted_at is not null), 'deposits', count(*) filter (where won_at is not null))
        from public.opportunities o where o.property_id = p_property_id
        and (o.created_at at time zone p.timezone)::date between p_from and p_to),
      'on_table', (select jsonb_build_object('quotes', count(*), 'cents', coalesce(sum(total_cents), 0))
        from analytics.v_money_on_table t where t.property_id = p_property_id and t.currency = p.currency
        and (t.expired_at at time zone p.timezone)::date between p_from and p_to)),
    'assistant', (select jsonb_build_object('count', count(*), 'deposits', coalesce(sum(deposit_cents), 0),
        'total', coalesce(sum(total_cents), 0), 'confidence', coalesce(max(confidence), 'verified'))
      from analytics.v_assistant_deposits
      where property_id = p_property_id and currency = p.currency and paid_on between p_from and p_to),
    'response', (select jsonb_build_object('answered', count(seconds_to_first_response),
        'total', count(*), 'median', percentile_cont(0.5) within group (order by seconds_to_first_response))
      from analytics.v_response_times where property_id = p_property_id
      and (first_inbound_at at time zone p.timezone)::date between p_from and p_to),
    'response_bands', coalesce((select jsonb_agg(x order by x.ord) from (
        select case when inbound_hour < 8 then 'madrugada' when inbound_hour < 13 then 'mañana'
            when inbound_hour < 20 then 'tarde' else 'noche' end as band, min(inbound_hour) as ord,
          count(seconds_to_first_response) as n,
          percentile_cont(0.5) within group (order by seconds_to_first_response) as median
        from analytics.v_response_times where property_id = p_property_id
        and (first_inbound_at at time zone p.timezone)::date between p_from and p_to group by 1) x), '[]'),
    'extras', coalesce((select jsonb_agg(x order by x.cents desc) from (
        select segment, count(*) as stays, count(*) filter (where extras_revenue_cents > 0) as with_extras,
          sum(extras_revenue_cents) as cents
        from analytics.v_reservation_economics
        where property_id = p_property_id and currency = p.currency and status in ('checked_in', 'checked_out')
          and check_in between p_from and p_to group by 1) x), '[]')
  ) into v;
  return v;
end;
$$;

-- Lo que no depende del período: meses, caja que viene, ritmo de reservas y reservas nuevas de la semana.
create function public.revenue_outlook(p_property_id uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v jsonb; v_currency text;
begin
  perform private.check_finance(p_property_id);
  select currency into v_currency from public.properties where id = p_property_id;
  select jsonb_build_object(
    'months', coalesce((select jsonb_agg(to_jsonb(m) - 'org_id' - 'property_id' order by m.month)
      from analytics.v_months m where m.property_id = p_property_id), '[]'),
    'cash', (select to_jsonb(c) - 'org_id' - 'property_id' from analytics.v_cash_projection c
      where c.property_id = p_property_id and c.currency = v_currency),
    'other_cash', coalesce((select jsonb_agg(to_jsonb(c) - 'org_id' - 'property_id') from analytics.v_cash_projection c
      where c.property_id = p_property_id and c.currency <> v_currency), '[]'),
    'pace', coalesce((select jsonb_agg(x order by x.month) from (
        select date_trunc('month', date)::date as month, sum(nights_on_books)::int as nights,
          sum(nights_same_lead_last_year)::int as last_year, max(confidence) as confidence
        from analytics.v_pace where property_id = p_property_id and date < current_date + 120 group by 1) x), '[]'),
    'pickup', (select jsonb_build_object('reservations', count(*), 'nights', coalesce(sum(nights), 0),
        'total', coalesce(sum(total_cents) filter (where currency = v_currency), 0))
      from analytics.v_reservation_economics
      where property_id = p_property_id and booked_on > current_date - 7 and check_in >= current_date)
  ) into v;
  return v;
end;
$$;

-- Unidades libres de verdad por tipo y fecha (con el mismo criterio que el candado), ritmo y precio.
create function public.rate_facts(p_property_id uuid, p_days int default 120)
returns table (unit_type_id uuid, day date, units int, free int, sold int, last_year int, price_cents bigint, currency text)
language plpgsql stable security definer set search_path to '' as $$
begin
  perform private.check_finance(p_property_id);
  return query
  with t as (
    select u.unit_type_id as id, count(*)::int as n from public.units u
    where u.property_id = p_property_id and u.active group by 1
  ),
  d as (select generate_series(current_date, current_date + least(p_days, 180), interval '1 day')::date as day),
  taken as (
    select u.unit_type_id as id, g::date as day, count(distinct ru.unit_id)::int as n
    from public.reservation_units ru join public.units u on u.id = ru.unit_id
    cross join generate_series(greatest(lower(ru.stay), current_date), upper(ru.stay) - 1, interval '1 day') g
    where ru.property_id = p_property_id and ru.active and upper(ru.stay) > current_date group by 1, 2
  ),
  loose as (
    select r.unit_type_id as id, g::date as day, count(*)::int as n from public.reservations r
    cross join generate_series(greatest(r.check_in, current_date), r.check_out - 1, interval '1 day') g
    where r.property_id = p_property_id and r.status in ('tentative', 'confirmed', 'checked_in')
      and r.check_out > current_date
      and not exists (select 1 from public.reservation_units ru where ru.reservation_id = r.id) group by 1, 2
  ),
  blocked as (
    select b.unit_type_id as id, g::date as day, count(*)::int as n from public.inventory_blocks b
    cross join generate_series(greatest(b.starts_on, current_date), b.ends_on - 1, interval '1 day') g
    where b.property_id = p_property_id and b.ends_on > current_date and b.source <> 'channel_buffer'
      and (b.expires_at is null or b.expires_at > now()) group by 1, 2
  ),
  past as (
    select r.unit_type_id as id, g::date as day, count(*)::int as n from public.reservations r
    cross join generate_series(r.check_in, r.check_out - 1, interval '1 day') g
    where r.property_id = p_property_id and r.status in ('confirmed', 'checked_in', 'checked_out')
      and r.created_at <= now() - interval '364 days' and r.check_out > current_date - 364 group by 1, 2
  ),
  price as (
    select distinct on (x.unit_type_id, x.date) x.unit_type_id as id, x.date as day, x.price_cents, x.currency
    from public.rates x join public.rate_plans rp on rp.id = x.rate_plan_id and rp.active
    where x.property_id = p_property_id and x.date >= current_date and x.price_cents > 0
    order by x.unit_type_id, x.date, x.price_cents
  )
  select t.id, d.day, t.n,
    greatest(t.n - coalesce(taken.n, 0) - coalesce(loose.n, 0) - coalesce(blocked.n, 0), 0),
    coalesce(taken.n, 0) + coalesce(loose.n, 0), coalesce(past.n, 0), price.price_cents, price.currency
  from t cross join d
  left join taken on taken.id = t.id and taken.day = d.day
  left join loose on loose.id = t.id and loose.day = d.day
  left join blocked on blocked.id = t.id and blocked.day = d.day
  left join past on past.id = t.id and past.day = d.day - 364
  left join price on price.id = t.id and price.day = d.day
  order by t.id, d.day;
end;
$$;

-- Grupos de huéspedes parecidos: con quién viajan y si vuelven. Solo números, sin datos personales.
create function public.persona_clusters(p_property_id uuid)
returns jsonb language sql stable security definer set search_path to '' as $$
  with e as (
    select x.*, r.guest_id, o.occasion, extract(dow from x.check_in) in (4, 5, 6) as weekend,
      x.check_in - x.booked_on as lead_days, extract(month from x.check_in)::int as month
    from analytics.v_reservation_economics x
    join public.reservations r on r.id = x.reservation_id
    left join public.opportunities o on o.id = r.opportunity_id
    join public.properties p on p.id = x.property_id and p.currency = x.currency
    where x.property_id = p_property_id and r.guest_id is not null
  ),
  g as (
    select guest_id, mode() within group (order by segment) as segment, count(*) as stays, sum(total_cents) as value
    from e group by 1
  ),
  k as (
    select guest_id, stays, value, segment || case when stays > 1 then ':vuelve' else ':primera' end as key,
      ntile(4) over (order by value desc) = 1 as top_value from g
  ),
  j as (select k.key, k.top_value, e.* from e join k on k.guest_id = e.guest_id),
  top as (
    select key, kind, jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc) as list from (
      select key, kind, name, n, row_number() over (partition by key, kind order by n desc, name) as pos from (
        select j.key, 'city' as kind, gu.city as name, count(distinct j.guest_id) as n
          from j join public.guests gu on gu.id = j.guest_id where gu.city is not null group by 1, 3
        union all select key, 'channel', channel::text, count(*) from j group by 1, 3
        union all select key, 'occasion', occasion, count(*) from j where occasion is not null group by 1, 3
        union all select key, 'month', month::text, count(*) from j group by 1, 3
        union all select j.key, 'extra', i.item ->> 'name', count(*) from j
          join public.orders ord on ord.reservation_id = j.reservation_id and ord.status <> 'cancelled'
          cross join lateral jsonb_array_elements(ord.items) i(item) where i.item ->> 'name' is not null group by 1, 3
        union all select key, 'valued', aspect, sum(n) from (
          select k2.key, f.aspect, count(*) filter (where f.sentiment > 0) as n from public.feedback_items f
          join k k2 on k2.guest_id = f.guest_id where f.property_id = p_property_id group by 1, 2) v
          where n > 0 group by 1, 3
      ) a
    ) b where pos <= 4 group by 1, 2
  )
  select coalesce(jsonb_agg(c order by c.value desc), '[]') from (
    select j.key, split_part(j.key, ':', 1) as segment, split_part(j.key, ':', 2) = 'vuelve' as returning,
      count(distinct j.guest_id) as guests, count(*) as stays, sum(j.total_cents) as value,
      round(sum(j.total_cents) / count(distinct j.guest_id))::bigint as value_per_guest,
      count(distinct j.guest_id) filter (where j.top_value) as top_value_guests,
      round(avg(j.nights), 1) as nights, round(avg(j.adults), 1) as adults, round(avg(j.children), 1) as children,
      round(avg(j.weekend::int), 2) as weekend_share, round(avg(j.lead_days))::int as lead_days,
      round(avg(j.is_direct::int), 2) as direct_share, round(avg(j.extras_revenue_cents))::bigint as extras_per_stay,
      (select jsonb_object_agg(t.kind, t.list) from top t where t.key = j.key) as top
    from j group by j.key having count(distinct j.guest_id) >= 8
  ) c;
$$;

-- Deja a cada huésped con la persona de su grupo.
create function public.assign_personas(p_property_id uuid)
returns int language plpgsql set search_path to '' as $$
declare n int;
begin
  update public.guests g set persona_id = p.id
  from (
    select r.guest_id, mode() within group (order by x.segment) || case when count(*) > 1 then ':vuelve' else ':primera' end as key
    from analytics.v_reservation_economics x join public.reservations r on r.id = x.reservation_id
    where x.property_id = p_property_id and r.guest_id is not null group by 1
  ) k join public.personas p on p.property_id = p_property_id and p.cluster_key = k.key
  where g.id = k.guest_id and g.persona_id is distinct from p.id;
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke all on function private.check_finance(uuid) from public;
revoke all on function public.revenue_panel(uuid, date, date) from public, anon;
revoke all on function public.revenue_outlook(uuid) from public, anon;
revoke all on function public.rate_facts(uuid, int) from public, anon;
revoke all on function public.persona_clusters(uuid) from public, anon, authenticated;
revoke all on function public.assign_personas(uuid) from public, anon, authenticated;
grant execute on function public.revenue_panel(uuid, date, date) to authenticated, service_role;
grant execute on function public.revenue_outlook(uuid) to authenticated, service_role;
grant execute on function public.rate_facts(uuid, int) to authenticated, service_role;
grant execute on function public.persona_clusters(uuid) to service_role;
grant execute on function public.assign_personas(uuid) to service_role;
