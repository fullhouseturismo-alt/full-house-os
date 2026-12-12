-- Día 7: el bloqueo de una unidad (mantenimiento, uso propio, manual) pasa por el mismo candado
-- que las reservas. Toma el bloqueo por tipo, chequea unidad y tipo, y recién ahí inserta. Así
-- un bloqueo y una reserva sin unidad del mismo tipo no se pueden colar al mismo tiempo.
create or replace function public.block_unit(
  p_unit_id uuid,
  p_starts_on date,
  p_ends_on date,
  p_source text default 'maintenance',
  p_reason text default null
)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  u units%rowtype;
  v_id uuid;
begin
  if p_starts_on is null or p_ends_on is null or p_ends_on <= p_starts_on then
    raise exception 'fechas_invalidas';
  end if;
  if p_source not in ('manual', 'maintenance', 'owner_use') then
    raise exception 'tipo_invalido';
  end if;
  select * into u from units where id = p_unit_id and active;
  if not found then
    raise exception 'unidad_invalida';
  end if;

  perform private.lock_unit_types(array[u.unit_type_id]);

  if not public.unit_is_free(u.id, p_starts_on, p_ends_on) then
    raise exception 'unidad_ocupada';
  end if;
  if public.inventory_free(u.unit_type_id, p_starts_on, p_ends_on) < 1 then
    raise exception 'sin_lugar';
  end if;

  insert into inventory_blocks (org_id, property_id, unit_type_id, unit_id, starts_on, ends_on, source, reason)
  values (u.org_id, u.property_id, u.unit_type_id, u.id, p_starts_on, p_ends_on, p_source, p_reason)
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.block_unit(uuid, date, date, text, text) from public, anon, authenticated;
grant execute on function public.block_unit(uuid, date, date, text, text) to service_role;
