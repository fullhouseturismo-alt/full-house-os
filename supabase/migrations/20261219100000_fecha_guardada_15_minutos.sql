-- Motor de reservas web: la fecha queda guardada 15 minutos mientras el huésped paga la seña
-- (decisión de Matías, 15/12/2026). Es un bloqueo más de inventory_blocks, con vencimiento:
--   - lo crea solo hold_inventory(), con el mismo bloqueo por tipo y el mismo conteo que el candado;
--   - vencido deja de contar en el acto, sin depender de ninguna tarea programada;
--   - cuando entra la seña, reserve_inventory() lo cambia por la reserva en la misma transacción;
--   - si la seña entra fuera de tiempo, ya no hay bloqueo propio y decide el candado, como siempre.
-- El candado no se afloja: la exclusión de reservation_units y el conteo quedan iguales.

alter table public.inventory_blocks drop constraint inventory_blocks_source_check;
alter table public.inventory_blocks
  add column expires_at timestamptz,
  add column quote_id uuid references public.quotes (id) on delete cascade,
  add constraint inventory_blocks_source_check
    check (source in ('ical', 'pxsol', 'manual', 'maintenance', 'owner_use', 'channel_buffer', 'web_hold')),
  add constraint inventory_blocks_web_hold_check
    check ((source = 'web_hold') = (expires_at is not null) and (source = 'web_hold') = (quote_id is not null));
create unique index inventory_blocks_web_hold_idx on public.inventory_blocks (quote_id) where source = 'web_hold';
comment on column public.inventory_blocks.expires_at is 'Solo web_hold: hasta cuándo se guarda el lugar mientras se paga la seña. Vencido no cuenta como ocupado.';

alter table public.quotes
  add column hold_count int not null default 0,
  add column payment_link_expires_at timestamptz,
  add column mp_past_order_ids text[] not null default '{}';
comment on column public.quotes.hold_count is 'Cuántas veces se guardó la fecha para pagar esta cotización web (tope en hold_inventory).';
comment on column public.quotes.mp_past_order_ids is 'Órdenes anteriores de Mercado Pago: un pago tardío sobre un link viejo se tiene que reconocer igual.';
create index quotes_mp_past_orders_idx on public.quotes using gin (mp_past_order_ids);

-- Mismas funciones de siempre; lo único que cambia es que un bloqueo vencido no cuenta.
create or replace function public.inventory_free(
  p_unit_type_id uuid,
  p_check_in date,
  p_check_out date,
  p_exclude uuid default null,
  p_channel public.booking_channel default null
)
returns int
language sql stable set search_path = public, extensions as $$
  with nights as (
    select d::date as night
    from generate_series(p_check_in, p_check_out - 1, interval '1 day') d
  ),
  total as (
    select count(*)::int as n from units u where u.unit_type_id = p_unit_type_id and u.active
  )
  select coalesce(min(
    (select n from total)
    - (select count(*) from reservation_units ru join units u on u.id = ru.unit_id
        where u.unit_type_id = p_unit_type_id and ru.active and ru.stay @> n.night
          and ru.reservation_id is distinct from p_exclude)
    - (select count(*) from reservations r
        where r.unit_type_id = p_unit_type_id
          and r.status in ('tentative', 'confirmed', 'checked_in')
          and n.night >= r.check_in and n.night < r.check_out
          and r.id is distinct from p_exclude
          and not exists (select 1 from reservation_units ru where ru.reservation_id = r.id))
    - (select count(*) from inventory_blocks b
        where b.unit_type_id = p_unit_type_id
          and n.night >= b.starts_on and n.night < b.ends_on
          and (b.expires_at is null or b.expires_at > now())
          and (b.source <> 'channel_buffer' or b.channel = p_channel))
  ), 0)::int
  from nights n
$$;

create or replace function public.unit_is_free(
  p_unit_id uuid,
  p_check_in date,
  p_check_out date,
  p_exclude uuid default null
)
returns boolean
language sql stable set search_path = public, extensions as $$
  select not exists (
      select 1 from reservation_units ru
      where ru.unit_id = p_unit_id and ru.active
        and ru.stay && daterange(p_check_in, p_check_out, '[)')
        and ru.reservation_id is distinct from p_exclude)
    and not exists (
      select 1 from inventory_blocks b
      where b.unit_id = p_unit_id
        and (b.expires_at is null or b.expires_at > now())
        and b.starts_on < p_check_out and b.ends_on > p_check_in)
$$;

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
        and (b.expires_at is null or b.expires_at > now())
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
            and (b.expires_at is null or b.expires_at > now())
        and (b.source <> 'channel_buffer' or b.channel = p_channel))
    )::int as available,
    coalesce((select verified from fresh), false) as verified
  from types t cross join nights n
  order by t.unit_type_id, n.night
$$;

-- Una venta de OTA ya es una reserva; un lugar guardado todavía no. Si llega una reserva de OTA y lo
-- único que la frena son lugares guardados, se suelta el más nuevo (queda anotado en audit_log). Si
-- esa persona igual paga, el segundo chequeo al cobrar lo detecta y avisa.
create or replace function private.yield_web_holds(
  p_unit_type_id uuid,
  p_check_in date,
  p_check_out date,
  p_exclude uuid,
  p_channel public.booking_channel
)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  b inventory_blocks%rowtype;
begin
  if p_channel not in ('booking', 'airbnb', 'expedia', 'despegar', 'google', 'agoda', 'hostelworld') then
    return;
  end if;
  while public.inventory_free(p_unit_type_id, p_check_in, p_check_out, p_exclude, p_channel) < 1 loop
    delete from inventory_blocks where id = (
      select h.id from inventory_blocks h
      where h.unit_type_id = p_unit_type_id and h.source = 'web_hold' and h.expires_at > now()
        and h.starts_on < p_check_out and h.ends_on > p_check_in
      order by h.created_at desc limit 1
    ) returning * into b;
    exit when not found;
    insert into audit_log (org_id, action, entity, entity_id, diff)
    values (b.org_id, 'web_hold_yielded', 'inventory_block', b.id,
      jsonb_build_object('quote_id', b.quote_id, 'starts_on', b.starts_on, 'ends_on', b.ends_on, 'channel', p_channel, 'source', 'channel'));
  end loop;
end;
$$;
revoke execute on function private.yield_web_holds(uuid, date, date, uuid, public.booking_channel) from public;

create or replace function public.reserve_inventory(
  p_property_id uuid,
  p_unit_type_id uuid,
  p_check_in date,
  p_check_out date,
  p_unit_id uuid default null,
  p_reservation jsonb default '{}'::jsonb
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_org uuid;
  v_unit uuid := p_unit_id;
  v_channel public.booking_channel := coalesce(p_reservation->>'channel', 'other')::public.booking_channel;
  v_status public.reservation_status := coalesce(p_reservation->>'status', 'tentative')::public.reservation_status;
  v_id uuid;
begin
  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    raise exception 'fechas_invalidas';
  end if;
  if v_status not in ('tentative', 'confirmed', 'checked_in') then
    raise exception 'estado_invalido';
  end if;
  select ut.org_id into v_org from unit_types ut
  where ut.id = p_unit_type_id and ut.property_id = p_property_id;
  if v_org is null then
    raise exception 'tipo_invalido';
  end if;

  perform private.lock_unit_types(array[p_unit_type_id]);

  -- El lugar que esta misma persona tenía guardado mientras pagaba pasa a ser su reserva. Si más
  -- abajo no hay lugar, la excepción deshace todo y el lugar guardado queda como estaba.
  delete from inventory_blocks
  where source = 'web_hold' and quote_id = nullif(p_reservation->>'quote_id', '')::uuid;
  perform private.yield_web_holds(p_unit_type_id, p_check_in, p_check_out, null, v_channel);

  if public.inventory_free(p_unit_type_id, p_check_in, p_check_out, null, v_channel) < 1 then
    raise exception 'sin_lugar';
  end if;

  if v_unit is not null then
    if not exists (select 1 from units u where u.id = v_unit and u.unit_type_id = p_unit_type_id and u.active) then
      raise exception 'unidad_invalida';
    end if;
    if not public.unit_is_free(v_unit, p_check_in, p_check_out) then
      raise exception 'unidad_ocupada';
    end if;
  else
    v_unit := private.pick_free_unit(p_unit_type_id, p_check_in, p_check_out);
  end if;

  insert into reservations (
    org_id, property_id, guest_id, opportunity_id, quote_id, group_id, unit_type_id, rate_plan_id,
    check_in, check_out, adults, children, children_ages, status, channel, external_ref,
    ota_commission_pct, room_revenue_cents, extras_revenue_cents, total_cents, paid_cents, currency,
    arrival_time, special_requests, is_demo
  ) values (
    v_org, p_property_id,
    nullif(p_reservation->>'guest_id', '')::uuid,
    nullif(p_reservation->>'opportunity_id', '')::uuid,
    nullif(p_reservation->>'quote_id', '')::uuid,
    nullif(p_reservation->>'group_id', '')::uuid,
    p_unit_type_id,
    nullif(p_reservation->>'rate_plan_id', '')::uuid,
    p_check_in, p_check_out,
    coalesce((p_reservation->>'adults')::int, 2),
    coalesce((p_reservation->>'children')::int, 0),
    case when jsonb_typeof(p_reservation->'children_ages') = 'array'
      then array(select jsonb_array_elements_text(p_reservation->'children_ages')::int) end,
    v_status, v_channel,
    p_reservation->>'external_ref',
    coalesce((p_reservation->>'ota_commission_pct')::numeric, 0),
    coalesce((p_reservation->>'room_revenue_cents')::bigint, 0),
    coalesce((p_reservation->>'extras_revenue_cents')::bigint, 0),
    coalesce((p_reservation->>'total_cents')::bigint, 0),
    coalesce((p_reservation->>'paid_cents')::bigint, 0),
    coalesce(p_reservation->>'currency', 'ARS'),
    nullif(p_reservation->>'arrival_time', '')::time,
    p_reservation->>'special_requests',
    coalesce((p_reservation->>'is_demo')::boolean, false)
  ) returning id into v_id;

  if v_unit is not null then
    insert into reservation_units (org_id, property_id, reservation_id, unit_id, stay)
    values (v_org, p_property_id, v_id, v_unit, daterange(p_check_in, p_check_out, '[)'));
  end if;
  return v_id;
end;
$$;

-- Guarda un lugar para una cotización web. p_replaces: la cotización que esta misma persona tenía a
-- medias (si cambia de fechas, suelta la anterior y toma la nueva en un solo paso).
-- Errores: sin_lugar, cotizacion_invalida, demasiados_intentos.
create or replace function public.hold_inventory(
  p_quote_id uuid,
  p_minutes int,
  p_replaces uuid default null,
  p_max_holds int default 5
)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  q quotes%rowtype;
  old inventory_blocks%rowtype;
  v_type uuid;
  v_in date;
  v_out date;
  v_expires timestamptz;
  v_id uuid;
begin
  -- "no key" para no trabarse con reserve_inventory(), que apunta a esta cotización desde la reserva.
  select * into q from quotes where id = p_quote_id for no key update;
  if not found or q.created_by_type <> 'web' or q.status <> 'sent'
    or (q.valid_until is not null and q.valid_until <= now())
    or p_minutes not between 1 and 60 then
    raise exception 'cotizacion_invalida';
  end if;
  v_type := (q.items->>'unit_type_id')::uuid;
  v_in := (q.items->>'check_in')::date;
  v_out := (q.items->>'check_out')::date;
  if v_type is null or v_in is null or v_out is null or v_out <= v_in
    or not exists (select 1 from unit_types ut where ut.id = v_type and ut.property_id = q.property_id) then
    raise exception 'cotizacion_invalida';
  end if;

  select * into old from inventory_blocks
  where source = 'web_hold' and quote_id = p_replaces and property_id = q.property_id and quote_id <> p_quote_id;
  perform private.lock_unit_types(array[v_type, old.unit_type_id]);

  -- Ya lo tiene guardado: se devuelve el mismo vencimiento, no se estira.
  select b.id, b.expires_at into v_id, v_expires from inventory_blocks b
  where b.source = 'web_hold' and b.quote_id = p_quote_id and b.expires_at > now();
  if found then
    return jsonb_build_object('block_id', v_id, 'expires_at', v_expires, 'created', false);
  end if;
  if q.hold_count >= p_max_holds then
    raise exception 'demasiados_intentos';
  end if;

  delete from inventory_blocks where source = 'web_hold' and (
    quote_id = p_quote_id or id = old.id
    -- Limpieza: los vencidos de este tipo ya no cuentan para nadie.
    or (unit_type_id = v_type and expires_at <= now()));
  if public.inventory_free(v_type, v_in, v_out, null, 'direct_web') < 1 then
    raise exception 'sin_lugar';
  end if;

  v_expires := date_trunc('second', now()) + make_interval(mins => p_minutes);
  insert into inventory_blocks (org_id, property_id, unit_type_id, unit_id, starts_on, ends_on, source, quote_id, expires_at)
  values (q.org_id, q.property_id, v_type, private.pick_free_unit(v_type, v_in, v_out), v_in, v_out, 'web_hold', q.id, v_expires)
  returning id into v_id;
  update quotes set hold_count = hold_count + 1 where id = q.id;
  return jsonb_build_object(
    'block_id', v_id, 'expires_at', v_expires, 'created', true,
    'released', case when old.id is not null then jsonb_build_object(
      'unit_type_id', old.unit_type_id, 'from', old.starts_on, 'to', old.ends_on) end
  );
end;
$$;
revoke execute on function public.hold_inventory(uuid, int, uuid, int) from public, anon, authenticated;
grant execute on function public.hold_inventory(uuid, int, uuid, int) to service_role;
