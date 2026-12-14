-- Día 8: reserva de OTA que choca con el candado (docs/PMS.md, "Plan de choque").
-- Si una OTA ya vendió y el candado dice que no hay lugar, la reserva es real: no puede perderse
-- ni pisar otra. register_ota_overbooking() la guarda confirmada SIN unidad asignada (no toca
-- reservation_units de nadie: la restricción de exclusión sigue intacta) y, en la misma
-- transacción y con el mismo bloqueo por tipo que reserve_inventory(), crea la alerta en
-- overbooking_alerts. Una persona la reubica después.
-- No reemplaza ni saltea reserve_inventory() ni move_reservation(): solo se llama cuando
-- esas funciones respondieron sin_lugar o unidad_ocupada para una reserva de OTA. Si bajo el
-- bloqueo resulta que sí hay lugar, se niega (hay_lugar) para que se use el camino normal.
-- Con p_existing_reservation_id actualiza esa reserva (modificación de la OTA que ya no entra)
-- en vez de crear otra: le cambia fechas y tipo y le saca la unidad.

create or replace function public.register_ota_overbooking(
  p_property_id uuid,
  p_unit_type_id uuid,
  p_check_in date,
  p_check_out date,
  p_reservation jsonb default '{}'::jsonb,
  p_existing_reservation_id uuid default null,
  p_notes text default null
)
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_org uuid;
  v_channel public.booking_channel := coalesce(p_reservation->>'channel', 'other')::public.booking_channel;
  v_old reservations%rowtype;
  v_id uuid;
  v_conflict uuid;
  v_alert uuid;
begin
  if p_check_in is null or p_check_out is null or p_check_out <= p_check_in then
    raise exception 'fechas_invalidas';
  end if;
  if v_channel not in ('booking', 'airbnb', 'expedia', 'despegar', 'google', 'agoda', 'hostelworld', 'other') then
    raise exception 'canal_invalido';
  end if;
  select ut.org_id into v_org from unit_types ut
  where ut.id = p_unit_type_id and ut.property_id = p_property_id;
  if v_org is null then
    raise exception 'tipo_invalido';
  end if;

  if p_existing_reservation_id is not null then
    select * into v_old from reservations where id = p_existing_reservation_id for update;
    if not found or v_old.property_id <> p_property_id then
      raise exception 'reserva_inexistente';
    end if;
    if v_old.status not in ('tentative', 'confirmed', 'checked_in') then
      raise exception 'estado_invalido';
    end if;
    perform private.lock_unit_types(array[v_old.unit_type_id, p_unit_type_id]);
  else
    perform private.lock_unit_types(array[p_unit_type_id]);
  end if;

  -- Mismo cálculo que el candado: si hay lugar, que vaya por reserve_inventory/move_reservation.
  if public.inventory_free(p_unit_type_id, p_check_in, p_check_out, p_existing_reservation_id, v_channel) >= 1 then
    raise exception 'hay_lugar';
  end if;

  if p_existing_reservation_id is not null then
    delete from reservation_units where reservation_id = p_existing_reservation_id;
    update reservations
    set check_in = p_check_in, check_out = p_check_out, unit_type_id = p_unit_type_id
    where id = p_existing_reservation_id;
    v_id := p_existing_reservation_id;
  else
    insert into reservations (
      org_id, property_id, guest_id, group_id, unit_type_id, rate_plan_id,
      check_in, check_out, adults, children, children_ages, status, channel, external_ref,
      channex_booking_id, ota_commission_pct, room_revenue_cents, extras_revenue_cents,
      total_cents, paid_cents, currency, arrival_time, special_requests, is_demo
    ) values (
      v_org, p_property_id,
      nullif(p_reservation->>'guest_id', '')::uuid,
      nullif(p_reservation->>'group_id', '')::uuid,
      p_unit_type_id,
      nullif(p_reservation->>'rate_plan_id', '')::uuid,
      p_check_in, p_check_out,
      coalesce((p_reservation->>'adults')::int, 2),
      coalesce((p_reservation->>'children')::int, 0),
      case when jsonb_typeof(p_reservation->'children_ages') = 'array'
        then array(select jsonb_array_elements_text(p_reservation->'children_ages')::int) end,
      'confirmed', v_channel,
      p_reservation->>'external_ref',
      nullif(p_reservation->>'channex_booking_id', ''),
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
  end if;

  -- La reserva con la que choca: la activa más reciente del mismo tipo que se pisa en fechas.
  select r.id into v_conflict from reservations r
  where r.unit_type_id = p_unit_type_id
    and r.status in ('tentative', 'confirmed', 'checked_in')
    and r.check_in < p_check_out and r.check_out > p_check_in
    and r.id <> v_id
  order by r.created_at desc
  limit 1;

  insert into overbooking_alerts (org_id, property_id, reservation_id, conflicting_reservation_id, notes)
  values (v_org, p_property_id, v_id, v_conflict, p_notes)
  returning id into v_alert;

  return jsonb_build_object(
    'reservation_id', v_id,
    'alert_id', v_alert,
    'conflicting_reservation_id', v_conflict
  );
end;
$$;

revoke execute on function public.register_ota_overbooking(uuid, uuid, date, date, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.register_ota_overbooking(uuid, uuid, date, date, jsonb, uuid, text) to service_role;
