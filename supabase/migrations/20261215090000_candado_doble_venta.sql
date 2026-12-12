-- Día 7: candado contra la doble venta (docs/PMS.md, "Cómo se evita el overbooking").
-- Capa 1 en la base, dos piezas:
--   a) Restricción de exclusión: una unidad no puede tener dos reservas activas que se pisen.
--   b) reserve_inventory() y move_reservation(): toman un bloqueo por tipo de unidad dentro de la
--      transacción, cuentan lo libre (incluidas las reservas sin unidad asignada y los bloqueos) y
--      recién ahí escriben. Dos pedidos simultáneos por la última unidad: pasa uno solo.
-- Las llaman solo las funciones de src/domain/pms/ con la clave secreta. Nadie escribe directo en
-- reservations ni en reservation_units.

create extension if not exists btree_gist with schema extensions;

alter table public.reservation_units
  add constraint reservation_units_no_overlap
  exclude using gist (unit_id with =, stay with &&) where (active);

-- Unidades libres de un tipo en TODAS las noches del rango (el mínimo por noche), sin contar la
-- reserva p_exclude (para mover una reserva sin que choque consigo misma).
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
          and (b.source <> 'channel_buffer' or b.channel = p_channel))
  ), 0)::int
  from nights n
$$;

-- true si la unidad está libre (sin reservas activas ni bloqueos propios) en el rango.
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
        and b.starts_on < p_check_out and b.ends_on > p_check_in)
$$;

-- Bloqueo por tipo de unidad, en orden fijo para no trabarse cuando una operación toca dos tipos.
create or replace function private.lock_unit_types(p_ids uuid[])
returns void language plpgsql set search_path = '' as $$
declare
  v uuid;
begin
  for v in select distinct x from unnest(p_ids) as x where x is not null order by x loop
    perform pg_advisory_xact_lock(hashtextextended('inventory:' || v::text, 0));
  end loop;
end;
$$;

-- Elige una unidad libre del tipo para todo el rango (la primera por nombre), o null.
create or replace function private.pick_free_unit(
  p_unit_type_id uuid,
  p_check_in date,
  p_check_out date,
  p_exclude uuid default null
)
returns uuid language sql stable set search_path = public as $$
  select u.id from public.units u
  where u.unit_type_id = p_unit_type_id and u.active
    and public.unit_is_free(u.id, p_check_in, p_check_out, p_exclude)
  order by u.name
  limit 1
$$;

-- Crea una reserva pasando por el candado. Errores (en el mensaje):
--   sin_lugar: no queda unidad del tipo en alguna noche.
--   unidad_ocupada: la unidad pedida ya tiene reserva o bloqueo en esas fechas.
--   unidad_invalida, fechas_invalidas, tipo_invalido.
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

-- Mueve una reserva activa de fechas, de unidad o de tipo, pasando por el candado.
-- p_unit_id null: elige una unidad libre del tipo (o queda sin unidad si el tipo tiene lugar
-- pero ninguna unidad sola cubre todo el rango).
create or replace function public.move_reservation(
  p_reservation_id uuid,
  p_check_in date,
  p_check_out date,
  p_unit_id uuid default null,
  p_unit_type_id uuid default null
)
returns void
language plpgsql security definer set search_path = public, extensions as $$
declare
  r reservations%rowtype;
  v_type uuid;
  v_unit uuid := p_unit_id;
begin
  select * into r from reservations where id = p_reservation_id for update;
  if not found then
    raise exception 'reserva_inexistente';
  end if;
  if r.status not in ('tentative', 'confirmed', 'checked_in') then
    raise exception 'estado_invalido';
  end if;
  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    raise exception 'fechas_invalidas';
  end if;
  if v_unit is not null then
    select u.unit_type_id into v_type from units u
    where u.id = v_unit and u.property_id = r.property_id and u.active;
    if v_type is null then
      raise exception 'unidad_invalida';
    end if;
  else
    v_type := coalesce(p_unit_type_id, r.unit_type_id);
    if not exists (select 1 from unit_types ut where ut.id = v_type and ut.property_id = r.property_id) then
      raise exception 'tipo_invalido';
    end if;
  end if;

  perform private.lock_unit_types(array[r.unit_type_id, v_type]);

  if public.inventory_free(v_type, p_check_in, p_check_out, p_reservation_id, r.channel) < 1 then
    raise exception 'sin_lugar';
  end if;
  if v_unit is not null then
    if not public.unit_is_free(v_unit, p_check_in, p_check_out, p_reservation_id) then
      raise exception 'unidad_ocupada';
    end if;
  else
    v_unit := private.pick_free_unit(v_type, p_check_in, p_check_out, p_reservation_id);
  end if;

  delete from reservation_units where reservation_id = p_reservation_id;
  update reservations
  set check_in = p_check_in, check_out = p_check_out, unit_type_id = v_type
  where id = p_reservation_id;
  if v_unit is not null then
    insert into reservation_units (org_id, property_id, reservation_id, unit_id, stay)
    values (r.org_id, r.property_id, p_reservation_id, v_unit, daterange(p_check_in, p_check_out, '[)'));
  end if;
end;
$$;

revoke execute on function public.inventory_free(uuid, date, date, uuid, public.booking_channel) from public, anon;
revoke execute on function public.unit_is_free(uuid, date, date, uuid) from public, anon;
grant execute on function public.inventory_free(uuid, date, date, uuid, public.booking_channel) to authenticated, service_role;
grant execute on function public.unit_is_free(uuid, date, date, uuid) to authenticated, service_role;
revoke execute on function public.reserve_inventory(uuid, uuid, date, date, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.move_reservation(uuid, date, date, uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_inventory(uuid, uuid, date, date, uuid, jsonb) to service_role;
grant execute on function public.move_reservation(uuid, date, date, uuid, uuid) to service_role;
revoke execute on function private.lock_unit_types(uuid[]) from public;
revoke execute on function private.pick_free_unit(uuid, date, date, uuid) from public;
