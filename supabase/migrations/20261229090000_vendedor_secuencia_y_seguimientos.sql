-- Vendedor IA, secuencia de venta nueva (docs/VENDEDOR-FALLAS-Y-ESTILO.md):
-- 1. La fecha se guarda 15 minutos también cuando el link de la seña sale de una conversación.
--    El candado contra la doble venta no cambia: hold_inventory pasa por él igual que antes.
-- 2. Seguimientos: hasta 2 por conversación, con o sin cotización.
-- 3. Políticas nuevas: edad mínima, factura y cuotas.

-- ---------- 1. Guardar la fecha desde la conversación ----------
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
  if not found or q.created_by_type not in ('web', 'ai') or q.status <> 'sent'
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

-- ---------- 2. Seguimientos por conversación ----------
alter table public.quote_followups alter column quote_id drop not null;
alter table public.quote_followups drop constraint quote_followups_step_check;
alter table public.quote_followups add constraint quote_followups_step_check
  check (step in ('24h', '72h', '7d', 'web_2h', 'first', 'second'));
-- Los pasos viejos siguen siendo uno por cotización. Los nuevos, uno pendiente por conversación.
alter table public.quote_followups drop constraint quote_followups_quote_id_step_key;
create unique index quote_followups_quote_step_idx on public.quote_followups (quote_id, step)
  where step in ('24h', '72h', '7d', 'web_2h');
create unique index quote_followups_pending_idx on public.quote_followups (conversation_id, step)
  where step in ('first', 'second') and status = 'scheduled';
-- Lo que estaba programado con el esquema anterior no sale: el texto llevaba el link de la seña.
update public.quote_followups set status = 'cancelled', cancel_reason = 'replaced'
  where status = 'scheduled' and step in ('24h', '72h', '7d');

-- ---------- 3. Políticas nuevas ----------
alter table public.policies drop constraint policies_topic_check;
alter table public.policies add constraint policies_topic_check
  check (topic in ('children', 'pets', 'cancellation', 'checkin', 'checkout', 'deposit', 'smoking',
    'parking', 'other', 'age', 'invoice', 'installments'));
