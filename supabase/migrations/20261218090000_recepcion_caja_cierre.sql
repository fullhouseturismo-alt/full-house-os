-- Día 9: recepción, cuenta del huésped, caja, cierre diario, ficha de pasajeros y limpieza.
-- La plata se mueve solo con estas funciones (rol de servicio, después de chequear permisos en la
-- app): cada una hace todo o nada y no repite si llega dos veces la misma clave.

-- ---------- Columnas nuevas ----------
alter table public.reservations
  add column folio_extras_cents bigint not null default 0,
  add column key_info text,
  add column checked_in_at timestamptz,
  add column checked_out_at timestamptz;
comment on column public.reservations.folio_extras_cents is
  'Extras y ajustes cargados en la cuenta. Ya están sumados en extras_revenue_cents y total_cents.';

alter table public.folios add column label text;
create unique index folio_items_ref_key on public.folio_items (folio_id, source_ref) where source_ref is not null;
create unique index folios_main_key on public.folios (reservation_id) where kind = 'main' and reservation_id is not null;

alter table public.cash_sessions add column currency text not null default 'ARS' check (currency in ('ARS', 'USD'));
create unique index cash_sessions_one_open on public.cash_sessions (property_id) where closed_at is null;
alter table public.cash_movements
  add column currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  add column created_by uuid references auth.users (id) on delete set null,
  add column request_ref text unique;

alter table public.invoices
  add column request_id uuid unique,
  add column simulated boolean not null default true,
  add column customer_doc_type int,
  add column service_from date,
  add column service_to date,
  add column issued_at timestamptz,
  add column error text,
  add column created_by uuid references auth.users (id) on delete set null;

alter table public.guest_registrations
  add column rules_accepted_at timestamptz,
  add column extra jsonb not null default '{}'::jsonb;
grant select (rules_accepted_at, extra) on public.guest_registrations to authenticated;

create table public.daily_closes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  date date not null,
  status text not null default 'running' check (status in ('running', 'done', 'failed')),
  report jsonb not null default '{}'::jsonb,
  email_status text,
  error text,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, date)
);
select private.org_table('daily_closes', 'finance');

-- ---------- Permisos ----------
-- Caja, cuentas, pagos y fichas se leen según el área, pero nadie las escribe directo: si no,
-- desde el navegador se podría borrar un cobro sin dejar rastro.
do $$
declare t text; a text;
begin
  foreach t in array array['cash_sessions', 'folios', 'folio_items', 'payments', 'cash_movements', 'guest_registrations', 'housekeeping_logs'] loop
    foreach a in array array['insert', 'update', 'delete'] loop
      execute format('drop policy if exists %I on public.%I', t || '_' || a, t);
    end loop;
  end loop;
  -- Quien trabaja en un solo alojamiento ve solo el suyo (pendiente anotado el día 2).
  foreach t in array array['units', 'tasks', 'housekeeping_logs', 'cash_sessions', 'folios', 'payments', 'invoices', 'guest_registrations', 'daily_closes'] loop
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using ((select public.has_property_access(property_id)))',
      t || '_property', t);
  end loop;
end $$;
create policy folio_items_property on public.folio_items as restrictive for all to authenticated
  using (exists (select 1 from public.folios f where f.id = folio_id));
create policy cash_movements_property on public.cash_movements as restrictive for all to authenticated
  using (exists (select 1 from public.cash_sessions s where s.id = cash_session_id));

-- ---------- Cuenta del huésped ----------
create or replace function public.ensure_main_folio(p_reservation_id uuid)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_folio uuid;
  v_posted bigint;
  p record;
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found then raise exception 'reserva_inexistente'; end if;
  select id into v_folio from public.folios where reservation_id = r.id and kind = 'main';
  if v_folio is not null then return v_folio; end if;

  insert into public.folios (org_id, property_id, reservation_id, guest_id, currency)
  values (r.org_id, r.property_id, r.id, r.guest_id, r.currency) returning id into v_folio;

  for p in
    select * from public.payments
    where status = 'approved' and folio_id is null
      and (reservation_id = r.id or (r.quote_id is not null and quote_id = r.quote_id))
  loop
    insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, source_ref)
    values (r.org_id, v_folio, 'payment', 'Pago anterior', -p.amount_cents, -p.amount_cents, 'payment:' || p.id)
    on conflict do nothing;
    update public.payments set folio_id = v_folio where id = p.id;
  end loop;
  select coalesce(-sum(amount_cents), 0) into v_posted from public.folio_items where folio_id = v_folio;
  if r.paid_cents <> v_posted then
    insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, source_ref)
    values (r.org_id, v_folio, 'payment', 'Pagado antes de abrir la cuenta',
      v_posted - r.paid_cents, v_posted - r.paid_cents, 'opening:paid');
  end if;
  if r.extras_revenue_cents <> 0 then
    insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, source_ref)
    values (r.org_id, v_folio, 'extra', 'Extras de la reserva', r.extras_revenue_cents, r.extras_revenue_cents, 'opening:extras');
  end if;
  return v_folio;
end;
$$;

-- Cargo, consumo o ajuste. Suma al total de la reserva, así el saldo es uno solo en todo el sistema.
create or replace function public.folio_charge(
  p_reservation_id uuid, p_kind text, p_description text, p_quantity numeric, p_unit_price_cents bigint,
  p_ref text, p_folio_id uuid default null, p_reason text default null, p_user uuid default null, p_date date default null
)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_main uuid;
  v_folio uuid;
  v_item uuid;
  v_amount bigint := round(p_quantity * p_unit_price_cents)::bigint;
begin
  if p_kind not in ('consumption', 'extra', 'order', 'tax', 'adjustment') or coalesce(trim(p_description), '') = '' then
    raise exception 'cargo_invalido';
  end if;
  v_main := public.ensure_main_folio(p_reservation_id);
  select * into r from public.reservations where id = p_reservation_id for update;
  v_folio := coalesce(p_folio_id, v_main);
  if not exists (select 1 from public.folios where id = v_folio and reservation_id = r.id) then
    raise exception 'cuenta_inexistente';
  end if;
  select i.id into v_item from public.folio_items i join public.folios f on f.id = i.folio_id
  where f.reservation_id = r.id and i.source_ref = p_ref;
  if v_item is not null then return v_item; end if;

  if p_kind = 'adjustment' then
    if v_amount = 0 or coalesce(trim(p_reason), '') = '' then raise exception 'ajuste_sin_motivo'; end if;
    if r.status not in ('confirmed', 'checked_in', 'checked_out') then raise exception 'estado_invalido'; end if;
    if r.total_cents + v_amount < 0 then raise exception 'ajuste_excede'; end if;
  else
    if v_amount <= 0 or p_quantity <= 0 then raise exception 'cargo_invalido'; end if;
    if r.status not in ('confirmed', 'checked_in') then raise exception 'estado_invalido'; end if;
  end if;

  insert into public.folio_items (org_id, folio_id, kind, description, quantity, unit_price_cents, amount_cents, posted_for, source_ref, created_by, reason)
  values (r.org_id, v_folio, p_kind, trim(p_description), p_quantity, p_unit_price_cents, v_amount, p_date, p_ref, p_user, nullif(trim(p_reason), ''))
  returning id into v_item;
  update public.reservations set
    extras_revenue_cents = extras_revenue_cents + v_amount,
    folio_extras_cents = folio_extras_cents + v_amount,
    total_cents = total_cents + v_amount
  where id = r.id;
  return v_item;
end;
$$;

-- Cobro o devolución. El efectivo pide caja abierta; los demás medios entran a la caja si hay una.
create or replace function public.folio_payment(
  p_reservation_id uuid, p_method text, p_amount_cents bigint, p_ref text, p_refund boolean default false,
  p_folio_id uuid default null, p_detail text default null, p_user uuid default null
)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_main uuid;
  v_folio uuid;
  v_session uuid;
  v_payment uuid;
  v_signed bigint := case when p_refund then -p_amount_cents else p_amount_cents end;
begin
  if p_amount_cents is null or p_amount_cents <= 0 then raise exception 'monto_invalido'; end if;
  if p_method not in ('cash', 'transfer', 'debit', 'credit', 'mercadopago', 'other') then raise exception 'medio_invalido'; end if;
  v_main := public.ensure_main_folio(p_reservation_id);
  select * into r from public.reservations where id = p_reservation_id for update;
  v_folio := coalesce(p_folio_id, v_main);
  if not exists (select 1 from public.folios where id = v_folio and reservation_id = r.id) then
    raise exception 'cuenta_inexistente';
  end if;
  select id into v_payment from public.payments where provider_payment_id = 'panel-' || p_ref;
  if v_payment is not null then return v_payment; end if;

  if not p_refund and r.status not in ('tentative', 'confirmed', 'checked_in', 'checked_out') then raise exception 'estado_invalido'; end if;
  if not p_refund and p_amount_cents > r.total_cents - r.paid_cents then raise exception 'pago_excede'; end if;
  if p_refund and p_amount_cents > r.paid_cents then raise exception 'devolucion_excede'; end if;

  select id into v_session from public.cash_sessions where property_id = r.property_id and closed_at is null for update;
  if v_session is null and p_method = 'cash' then raise exception 'caja_cerrada'; end if;

  insert into public.payments (org_id, property_id, reservation_id, folio_id, cash_session_id, provider, provider_payment_id,
    amount_cents, currency, status, method_detail, paid_at)
  values (r.org_id, r.property_id, r.id, v_folio, v_session, p_method, 'panel-' || p_ref,
    v_signed, r.currency, 'approved', nullif(trim(p_detail), ''), now())
  returning id into v_payment;
  insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, posted_for, source_ref, created_by, reason)
  values (r.org_id, v_folio, case when p_refund then 'refund' else 'payment' end,
    case when p_refund then 'Devolución' else 'Pago' end, -v_signed, -v_signed, current_date, 'payment:' || v_payment, p_user, nullif(trim(p_detail), ''));
  if v_session is not null then
    insert into public.cash_movements (org_id, cash_session_id, kind, method, amount_cents, currency, payment_id, description, created_by)
    values (r.org_id, v_session, case when p_refund then 'refund_out' else 'payment_in' end, p_method, p_amount_cents, r.currency,
      v_payment, nullif(trim(p_detail), ''), p_user);
  end if;
  update public.reservations set paid_cents = paid_cents + v_signed where id = r.id;
  return v_payment;
end;
$$;

-- Divide la cuenta: pasa renglones enteros o un monto a otra cuenta de la misma estadía.
create or replace function public.split_folio(
  p_reservation_id uuid, p_label text, p_ref text, p_item_ids uuid[] default '{}', p_amount_cents bigint default null, p_user uuid default null
)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_main uuid;
  v_new uuid;
  v_moved int;
  v_amount bigint := coalesce(p_amount_cents, 0);
begin
  v_main := public.ensure_main_folio(p_reservation_id);
  select * into r from public.reservations where id = p_reservation_id;
  select f.id into v_new from public.folios f join public.folio_items i on i.folio_id = f.id
    where f.reservation_id = r.id and f.kind = 'split' and i.source_ref = 'split-in:' || p_ref;
  if v_new is not null then return v_new; end if;
  if r.status not in ('confirmed', 'checked_in') then raise exception 'estado_invalido'; end if;
  if coalesce(trim(p_label), '') = '' or v_amount < 0 or (cardinality(p_item_ids) = 0 and v_amount = 0)
    -- El tope es lo que falta pagar de la estadía, aunque todavía no esté todo cargado noche por noche.
    or v_amount > r.total_cents - r.paid_cents then
    raise exception 'division_invalida';
  end if;
  insert into public.folios (org_id, property_id, reservation_id, guest_id, kind, currency, label)
  values (r.org_id, r.property_id, r.id, null, 'split', r.currency, trim(p_label)) returning id into v_new;
  if cardinality(p_item_ids) > 0 then
    update public.folio_items set folio_id = v_new
    where id = any(p_item_ids) and folio_id = v_main and kind not in ('payment', 'refund');
    get diagnostics v_moved = row_count;
    if v_moved <> cardinality(p_item_ids) then raise exception 'division_invalida'; end if;
  end if;
  insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, source_ref, created_by, reason)
  values
    (r.org_id, v_main, 'adjustment', 'Pasado a la cuenta de ' || trim(p_label), -v_amount, -v_amount, 'split-out:' || p_ref, p_user, 'División de cuenta'),
    (r.org_id, v_new, 'adjustment', 'Parte de la estadía', v_amount, v_amount, 'split-in:' || p_ref, p_user, 'División de cuenta');
  return v_new;
end;
$$;

-- Carga las noches anteriores a p_until que todavía no estén en la cuenta. Reparte lo que falta del
-- alojamiento entre las noches que faltan, así la suma siempre da el total aunque cambie la estadía.
create or replace function public.post_room_nights(p_reservation_id uuid, p_until date, p_user uuid default null)
returns int language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_folio uuid;
  v_left bigint;
  v_nights date[];
  v_amount bigint;
  v_count int := 0;
begin
  v_folio := public.ensure_main_folio(p_reservation_id);
  select * into r from public.reservations where id = p_reservation_id for update;
  if r.status <> 'checked_in' then raise exception 'estado_invalido'; end if;
  select r.room_revenue_cents - coalesce(sum(i.amount_cents), 0) into v_left
  from public.folio_items i join public.folios f on f.id = i.folio_id
  where f.reservation_id = r.id and i.kind = 'room_night';
  select coalesce(array_agg(g::date order by g), '{}') into v_nights
  from generate_series(r.check_in::timestamp, (r.check_out - 1)::timestamp, interval '1 day') g
  where not exists (
    select 1 from public.folio_items i join public.folios f on f.id = i.folio_id
    where f.reservation_id = r.id and i.kind = 'room_night' and i.posted_for = g::date);
  for n in 1 .. cardinality(v_nights) loop
    exit when v_nights[n] >= p_until;
    v_amount := case when n = cardinality(v_nights) then v_left else greatest(v_left, 0) / (cardinality(v_nights) - n + 1) end;
    insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, posted_for, source_ref, created_by)
    values (r.org_id, v_folio, 'room_night', 'Alojamiento, noche del ' || to_char(v_nights[n], 'DD/MM'), v_amount, v_amount,
      v_nights[n], 'night:' || v_nights[n], p_user);
    v_left := v_left - v_amount;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- ---------- Limpieza ----------
create or replace function public.set_unit_housekeeping(
  p_unit_id uuid, p_status public.housekeeping_status, p_user uuid default null, p_notes text default null
)
returns boolean language plpgsql set search_path = '' as $$
declare u public.units;
begin
  select * into u from public.units where id = p_unit_id for update;
  if not found then raise exception 'unidad_invalida'; end if;
  -- "Limpia" se puede repetir: es como se anota el repaso de una unidad ocupada.
  if u.housekeeping_status = p_status and p_status <> 'clean' then return false; end if;
  update public.units set housekeeping_status = p_status where id = u.id;
  insert into public.housekeeping_logs (org_id, property_id, unit_id, from_status, to_status, user_id, notes)
  values (u.org_id, u.property_id, u.id, u.housekeeping_status, p_status, p_user, nullif(trim(p_notes), ''));
  return true;
end;
$$;

-- ---------- Check-in y check-out ----------
create or replace function public.check_in_reservation(
  p_reservation_id uuid, p_today date, p_key_info text default null, p_allow_dirty boolean default false, p_user uuid default null
)
returns void language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_unit public.units;
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found then raise exception 'reserva_inexistente'; end if;
  if r.status <> 'confirmed' then raise exception 'estado_invalido'; end if;
  if p_today < r.check_in then raise exception 'llegada_futura'; end if;
  if p_today >= r.check_out then raise exception 'estadia_vencida'; end if;
  select u.* into v_unit from public.reservation_units ru join public.units u on u.id = ru.unit_id
  where ru.reservation_id = r.id and ru.active limit 1;
  if v_unit.id is null then raise exception 'sin_unidad'; end if;
  if exists (
    select 1 from public.reservation_units ru join public.reservations o on o.id = ru.reservation_id
    where ru.unit_id = v_unit.id and o.id <> r.id and o.status = 'checked_in'
  ) then raise exception 'unidad_con_huesped'; end if;
  if v_unit.housekeeping_status = 'out_of_service' then raise exception 'unidad_fuera_de_servicio'; end if;
  if v_unit.housekeeping_status = 'dirty' and not p_allow_dirty then raise exception 'unidad_sucia'; end if;
  perform public.ensure_main_folio(r.id);
  update public.reservations
  set status = 'checked_in', checked_in_at = now(), key_info = nullif(trim(p_key_info), '')
  where id = r.id;
end;
$$;

-- Cierra la estadía: carga lo que falte, exige saldo cero (salvo autorización con motivo), cierra
-- las cuentas y deja la unidad sucia para limpieza. Devuelve el saldo que quedó.
create or replace function public.check_out_reservation(
  p_reservation_id uuid, p_allow_balance boolean default false, p_reason text default null, p_user uuid default null
)
returns bigint language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_main uuid;
  v_charges bigint;
  v_balance bigint;
  v_unit uuid;
  v_allowed boolean := p_allow_balance and coalesce(trim(p_reason), '') <> '';
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found then raise exception 'reserva_inexistente'; end if;
  if r.status <> 'checked_in' then raise exception 'estado_invalido'; end if;
  perform public.post_room_nights(r.id, r.check_out, p_user);
  v_main := public.ensure_main_folio(r.id);
  select coalesce(sum(i.amount_cents), 0) into v_charges
  from public.folio_items i join public.folios f on f.id = i.folio_id
  where f.reservation_id = r.id and i.kind not in ('payment', 'refund');
  if v_charges <> r.total_cents then
    insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, source_ref, created_by, reason)
    values (r.org_id, v_main, 'adjustment', 'Diferencia con el total de la reserva', r.total_cents - v_charges, r.total_cents - v_charges,
      'checkout:total', p_user, 'El total de la reserva cambió');
  end if;
  v_balance := r.total_cents - r.paid_cents;
  if v_balance <> 0 and not v_allowed then raise exception 'saldo_pendiente'; end if;
  -- Con la cuenta dividida, cada parte tiene que estar en cero.
  if not v_allowed and exists (select 1 from public.folios where reservation_id = r.id and balance_cents <> 0) then
    raise exception 'cuentas_descuadradas';
  end if;
  update public.folios set status = 'closed' where reservation_id = r.id;
  select unit_id into v_unit from public.reservation_units where reservation_id = r.id limit 1;
  update public.reservations set status = 'checked_out', checked_out_at = now() where id = r.id;
  if v_unit is not null then
    perform public.set_unit_housekeeping(v_unit, 'dirty', p_user, 'Salida del huésped');
  end if;
  return v_balance;
end;
$$;

-- No-show: la seña queda como cargo retenido y la cuenta cierra en cero.
create or replace function public.settle_no_show(p_reservation_id uuid, p_user uuid default null)
returns void language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_main uuid;
  v_sum bigint;
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found or r.status <> 'no_show' then raise exception 'estado_invalido'; end if;
  v_main := public.ensure_main_folio(r.id);
  select coalesce(sum(i.amount_cents), 0) into v_sum
  from public.folio_items i join public.folios f on f.id = i.folio_id where f.reservation_id = r.id;
  if v_sum <> 0 then
    insert into public.folio_items (org_id, folio_id, kind, description, unit_price_cents, amount_cents, source_ref, created_by, reason)
    values (r.org_id, v_main, 'adjustment', case when v_sum < 0 then 'Seña retenida' else 'Cargos anulados' end, -v_sum, -v_sum,
      'no_show', p_user, 'El huésped no se presentó')
    on conflict do nothing;
  end if;
  update public.folios set status = 'closed' where reservation_id = r.id;
end;
$$;

-- ---------- Caja ----------
create or replace function public.open_cash_session(p_property_id uuid, p_opening_cents bigint, p_user uuid default null)
returns uuid language plpgsql set search_path = '' as $$
declare p public.properties; v_id uuid;
begin
  select * into p from public.properties where id = p_property_id;
  if not found or p_opening_cents is null or p_opening_cents < 0 then raise exception 'monto_invalido'; end if;
  insert into public.cash_sessions (org_id, property_id, opened_by, opening_cents, currency)
  values (p.org_id, p.id, p_user, p_opening_cents, p.currency) returning id into v_id;
  return v_id;
exception when unique_violation then raise exception 'caja_abierta';
end;
$$;

-- Lo que tiene que haber por moneda y medio: {"ARS:cash": 150000, "ARS:transfer": 80000}.
create or replace function public.cash_session_expected(p_session_id uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with m as (
    select s.currency || ':cash' as k, s.opening_cents as v from public.cash_sessions s where s.id = p_session_id
    union all
    select c.currency || ':' || c.method,
      case when c.kind in ('payment_in', 'deposit') then c.amount_cents else -c.amount_cents end
    from public.cash_movements c where c.cash_session_id = p_session_id
  )
  select coalesce(jsonb_object_agg(k, total), '{}'::jsonb) from (select k, sum(v)::bigint as total from m group by k) t
$$;

create or replace function public.add_cash_movement(
  p_session_id uuid, p_kind text, p_amount_cents bigint, p_description text, p_ref text, p_user uuid default null
)
returns uuid language plpgsql set search_path = '' as $$
declare s public.cash_sessions; v_id uuid; v_cash bigint;
begin
  select * into s from public.cash_sessions where id = p_session_id for update;
  if not found or s.closed_at is not null then raise exception 'caja_cerrada'; end if;
  select id into v_id from public.cash_movements where request_ref = p_ref;
  if v_id is not null then return v_id; end if;
  if p_kind not in ('withdrawal', 'deposit', 'expense') or p_amount_cents is null or p_amount_cents <= 0 then raise exception 'monto_invalido'; end if;
  if coalesce(trim(p_description), '') = '' then raise exception 'falta_motivo'; end if;
  v_cash := coalesce((public.cash_session_expected(s.id) ->> (s.currency || ':cash'))::bigint, 0);
  if p_kind <> 'deposit' and p_amount_cents > v_cash then raise exception 'caja_sin_efectivo'; end if;
  insert into public.cash_movements (org_id, cash_session_id, kind, method, amount_cents, currency, description, created_by, request_ref)
  values (s.org_id, s.id, p_kind, 'cash', p_amount_cents, s.currency, trim(p_description), p_user, p_ref) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.close_cash_session(p_session_id uuid, p_counted jsonb, p_notes text default null, p_user uuid default null)
returns bigint language plpgsql set search_path = '' as $$
declare s public.cash_sessions; v_expected jsonb; v_diff bigint; v_any boolean;
begin
  select * into s from public.cash_sessions where id = p_session_id for update;
  if not found or s.closed_at is not null then raise exception 'caja_cerrada'; end if;
  v_expected := public.cash_session_expected(s.id);
  if exists (select 1 from jsonb_object_keys(v_expected) k where not (p_counted ? k)) then raise exception 'arqueo_incompleto'; end if;
  select coalesce(sum((p_counted ->> k)::bigint - coalesce((v_expected ->> k)::bigint, 0)) filter (where k like s.currency || ':%'), 0),
         coalesce(bool_or((p_counted ->> k)::bigint <> coalesce((v_expected ->> k)::bigint, 0)), false)
  into v_diff, v_any from jsonb_object_keys(p_counted) k;
  if v_any and coalesce(trim(p_notes), '') = '' then raise exception 'falta_motivo'; end if;
  update public.cash_sessions set closed_at = now(), closed_by = p_user, expected = v_expected, counted = p_counted,
    difference_cents = v_diff, notes = nullif(trim(p_notes), '') where id = s.id;
  return v_diff;
end;
$$;

-- ---------- Ficha de pasajeros ----------
-- La clave vive en Vault; el número de documento se guarda cifrado.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'guest_docs_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'guest_docs_key', 'Cifra documentos de huéspedes');
  end if;
end $$;

create or replace function public.guest_docs_key()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'guest_docs_key'
$$;

-- Guarda la ficha completa de una estadía (reemplaza la lista). Si un pasajero ya cargado viene sin
-- número o sin foto, conserva los que tenía. Devuelve las rutas de archivos que quedaron sin uso.
create or replace function public.save_guest_registrations(
  p_reservation_id uuid, p_people jsonb, p_via text, p_retain_until date, p_rules_accepted boolean default false,
  p_arrival_time time default null, p_user uuid default null
)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  r public.reservations;
  p jsonb;
  v_keep uuid[] := '{}';
  v_id uuid;
  v_old public.guest_registrations;
  v_orphans text[] := '{}';
  v_gone text[];
  v_doc text;
  v_primary boolean := true;
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found then raise exception 'reserva_inexistente'; end if;
  if r.status not in ('tentative', 'confirmed', 'checked_in', 'checked_out') then raise exception 'estado_invalido'; end if;
  if jsonb_typeof(p_people) <> 'array' or jsonb_array_length(p_people) = 0 or jsonb_array_length(p_people) > 30 then
    raise exception 'ficha_invalida';
  end if;
  for p in select * from jsonb_array_elements(p_people) loop
    v_old := null;
    if p ->> 'id' is not null then
      select * into v_old from public.guest_registrations where id = (p ->> 'id')::uuid and reservation_id = r.id;
      if not found then raise exception 'ficha_invalida'; end if;
    end if;
    v_doc := nullif(trim(p ->> 'document_number'), '');
    v_id := coalesce(v_old.id, gen_random_uuid());
    if v_old.document_photo_path is not null and p ->> 'document_photo_path' is not null then
      v_orphans := array_append(v_orphans, v_old.document_photo_path);
    end if;
    if v_old.signature_path is not null and p ->> 'signature_path' is not null then
      v_orphans := array_append(v_orphans, v_old.signature_path);
    end if;
    insert into public.guest_registrations as g (
      id, org_id, property_id, reservation_id, guest_id, is_primary, first_name, last_name, document_type,
      document_number_encrypted, nationality, birth_date, address, vehicle_plate, signature_path, document_photo_path,
      completed_via, completed_at, retain_until, rules_accepted_at, extra)
    values (
      v_id, r.org_id, r.property_id, r.id, case when v_primary then r.guest_id end, v_primary,
      trim(p ->> 'first_name'), trim(p ->> 'last_name'), p ->> 'document_type',
      case when v_doc is null then null else extensions.pgp_sym_encrypt(v_doc, public.guest_docs_key()) end,
      p ->> 'nationality', (p ->> 'birth_date')::date, p ->> 'address', p ->> 'vehicle_plate',
      p ->> 'signature_path', p ->> 'document_photo_path', p_via, now(), p_retain_until,
      case when p_rules_accepted then now() end, coalesce(p -> 'extra', '{}'::jsonb))
    on conflict (id) do update set
      is_primary = excluded.is_primary, guest_id = excluded.guest_id, first_name = excluded.first_name, last_name = excluded.last_name,
      document_type = excluded.document_type,
      document_number_encrypted = coalesce(excluded.document_number_encrypted, g.document_number_encrypted),
      nationality = excluded.nationality, birth_date = excluded.birth_date, address = excluded.address,
      vehicle_plate = excluded.vehicle_plate,
      signature_path = coalesce(excluded.signature_path, g.signature_path),
      document_photo_path = coalesce(excluded.document_photo_path, g.document_photo_path),
      completed_via = excluded.completed_via, completed_at = excluded.completed_at, retain_until = excluded.retain_until,
      rules_accepted_at = coalesce(excluded.rules_accepted_at, g.rules_accepted_at), extra = excluded.extra;
    v_keep := array_append(v_keep, v_id);
    v_primary := false;
  end loop;
  select array_agg(x) filter (where x is not null) into v_gone
  from public.guest_registrations g cross join lateral unnest(array[g.document_photo_path, g.signature_path]) x
  where g.reservation_id = r.id and not (g.id = any(v_keep));
  delete from public.guest_registrations where reservation_id = r.id and not (id = any(v_keep));
  if p_arrival_time is not null then
    update public.reservations set arrival_time = p_arrival_time where id = r.id;
  end if;
  insert into public.audit_log (org_id, user_id, action, entity, entity_id, diff)
  values (r.org_id, p_user, 'registration_saved', 'reservation', r.id, jsonb_build_object('people', cardinality(v_keep), 'via', p_via));
  return v_orphans || coalesce(v_gone, '{}');
end;
$$;

-- Quién puede ver documentos: dueño, encargado y recepción del hotel. La agencia no.
create or replace function public.can_view_guest_docs(p_org uuid, p_property uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_direct_role(p_org, array['owner', 'manager', 'reception']::public.member_role[])
    and public.has_property_access(p_property)
$$;

-- Números de documento. Cada lectura queda en audit_log antes de devolver nada.
create or replace function public.read_guest_documents(p_ids uuid[], p_purpose text)
returns table (registration_id uuid, document_number text) language plpgsql security definer set search_path = '' as $$
declare v_key text;
begin
  if cardinality(p_ids) > 1000 then raise exception 'demasiadas_fichas'; end if;
  insert into public.audit_log (org_id, user_id, action, entity, entity_id, diff)
  select g.org_id, auth.uid(), 'guest_document_viewed', 'guest_registration', g.id, jsonb_build_object('purpose', left(p_purpose, 60))
  from public.guest_registrations g
  where g.id = any(p_ids) and g.document_number_encrypted is not null and public.can_view_guest_docs(g.org_id, g.property_id);
  v_key := public.guest_docs_key();
  return query
    select g.id, extensions.pgp_sym_decrypt(g.document_number_encrypted, v_key)
    from public.guest_registrations g
    where g.id = any(p_ids) and g.document_number_encrypted is not null and public.can_view_guest_docs(g.org_id, g.property_id);
end;
$$;

-- Ruta de la foto o la firma, con el mismo permiso y registro.
create or replace function public.open_guest_file(p_id uuid, p_kind text)
returns text language plpgsql security definer set search_path = '' as $$
declare g public.guest_registrations; v_path text;
begin
  select * into g from public.guest_registrations where id = p_id;
  if not found or not public.can_view_guest_docs(g.org_id, g.property_id) then return null; end if;
  v_path := case p_kind when 'photo' then g.document_photo_path when 'signature' then g.signature_path end;
  if v_path is null then return null; end if;
  insert into public.audit_log (org_id, user_id, action, entity, entity_id, diff)
  values (g.org_id, auth.uid(), 'guest_document_viewed', 'guest_registration', g.id, jsonb_build_object('purpose', p_kind));
  return v_path;
end;
$$;

-- Archivos cifrados por la app. Sin políticas: solo los toca el servidor.
insert into storage.buckets (id, name, public, file_size_limit)
values ('guest-docs', 'guest-docs', false, 6291456) on conflict (id) do nothing;

-- ---------- Quién ejecuta qué ----------
do $$
declare f text;
begin
  foreach f in array array[
    'ensure_main_folio(uuid)',
    'folio_charge(uuid, text, text, numeric, bigint, text, uuid, text, uuid, date)',
    'folio_payment(uuid, text, bigint, text, boolean, uuid, text, uuid)',
    'split_folio(uuid, text, text, uuid[], bigint, uuid)',
    'post_room_nights(uuid, date, uuid)',
    'set_unit_housekeeping(uuid, public.housekeeping_status, uuid, text)',
    'check_in_reservation(uuid, date, text, boolean, uuid)',
    'check_out_reservation(uuid, boolean, text, uuid)',
    'settle_no_show(uuid, uuid)',
    'open_cash_session(uuid, bigint, uuid)',
    'cash_session_expected(uuid)',
    'add_cash_movement(uuid, text, bigint, text, text, uuid)',
    'close_cash_session(uuid, jsonb, text, uuid)',
    'guest_docs_key()',
    'save_guest_registrations(uuid, jsonb, text, date, boolean, time, uuid)',
    'can_view_guest_docs(uuid, uuid)',
    'read_guest_documents(uuid[], text)',
    'open_guest_file(uuid, text)'
  ] loop
    execute format('revoke execute on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
grant execute on function public.cash_session_expected(uuid) to authenticated;
grant execute on function public.can_view_guest_docs(uuid, uuid) to authenticated;
grant execute on function public.read_guest_documents(uuid[], text) to authenticated;
grant execute on function public.open_guest_file(uuid, text) to authenticated;
