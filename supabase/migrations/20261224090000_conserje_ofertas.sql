-- Día 15: conserje por QR, pedidos, tareas con vencimiento y motor de próxima oferta.

-- Intentos de abrir la estadía desde el QR de la unidad (pide el apellido). Solo la usa el servidor.
create table public.qr_access_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  property_id uuid not null references public.properties(id) on delete cascade,
  unit_id uuid not null references public.units(id) on delete cascade,
  ip_hash text not null,
  ok boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index qr_access_attempts_unit_idx on public.qr_access_attempts (unit_id, created_at desc);
create trigger qr_access_attempts_updated_at before update on public.qr_access_attempts
  for each row execute function public.set_updated_at();
alter table public.qr_access_attempts enable row level security;
revoke all on public.qr_access_attempts from anon, authenticated;

-- Tareas: un pedido del huésped genera una sola tarea, y el aviso de vencida sale una sola vez.
alter table public.tasks add column overdue_notified_at timestamptz;
create unique index tasks_guest_ref_idx on public.tasks (property_id, source_ref)
  where source_ref like 'guest:%' or source_ref like 'msg:%' or source_ref like 'order:%' or source_ref like 'pulse:%';
create index tasks_overdue_idx on public.tasks (due_at)
  where status in ('open', 'in_progress') and overdue_notified_at is null;

-- Pedidos: clave propia contra el doble toque, día del servicio (para el cupo) y pago.
alter table public.orders
  add column client_ref text,
  add column service_date date,
  add column payment_link text,
  add column mp_order_id text,
  add column paid_at timestamptz;
create unique index orders_client_ref_idx on public.orders (property_id, client_ref) where client_ref is not null;
create unique index orders_mp_order_idx on public.orders (mp_order_id) where mp_order_id is not null;
create index orders_service_date_idx on public.orders (property_id, service_date);

-- Una misma oferta se cuenta una vez por estadía, ventana y día: recargar la página no suma.
alter table public.offer_impressions add column shown_on date;
create unique index offer_impressions_once_idx
  on public.offer_impressions (reservation_id, offer_id, "window", channel, shown_on) where shown_on is not null;
create index offer_impressions_property_idx on public.offer_impressions (property_id, shown_at desc);

-- Cuántas unidades de una oferta hay pedidas para un día.
create or replace function public.offer_units_taken(p_offer_id uuid, p_date date)
returns numeric language sql stable set search_path to '' as $$
  select coalesce(sum((i ->> 'quantity')::numeric), 0)
  from public.orders o cross join lateral jsonb_array_elements(o.items) i
  where o.property_id = (select property_id from public.offers where id = p_offer_id)
    and o.service_date = p_date and o.status <> 'cancelled'
    and jsonb_typeof(o.items) = 'array' and i ->> 'offer_id' = p_offer_id::text;
$$;

-- Único camino para que un huésped acepte una oferta: revisa cupo con la oferta trabada, guarda el
-- pedido, lo carga a su cuenta y marca la oferta como aceptada. Con la misma clave devuelve lo mismo.
create or replace function public.place_guest_order(
  p_reservation_id uuid, p_offer_id uuid, p_quantity int, p_ref text, p_payment text,
  p_date date, p_impression_id uuid default null
) returns uuid language plpgsql set search_path to '' as $$
declare
  r public.reservations;
  o public.offers;
  v_order uuid;
  v_total bigint;
begin
  if coalesce(p_ref, '') = '' or p_quantity is null or p_quantity not between 1 and 10
     or p_payment not in ('folio', 'mercadopago') then
    raise exception 'pedido_invalido';
  end if;
  select * into o from public.offers where id = p_offer_id for update;
  select * into r from public.reservations where id = p_reservation_id for update;
  if o.id is null or r.id is null or o.property_id <> r.property_id then raise exception 'oferta_no_disponible'; end if;
  select id into v_order from public.orders where property_id = r.property_id and client_ref = p_ref;
  if v_order is not null then
    if not exists (select 1 from public.orders where id = v_order and reservation_id = r.id) then
      raise exception 'pedido_invalido';
    end if;
    return v_order;
  end if;
  if not o.active or o.price_cents <= 0 or o.currency <> r.currency then raise exception 'oferta_no_disponible'; end if;
  if r.status not in ('confirmed', 'checked_in') then raise exception 'estado_invalido'; end if;
  if p_date < r.check_in or p_date > r.check_out then raise exception 'fecha_invalida'; end if;
  if o.daily_capacity is not null
     and public.offer_units_taken(o.id, p_date) + p_quantity > o.daily_capacity then
    raise exception 'sin_cupo';
  end if;
  v_total := o.price_cents * p_quantity;
  insert into public.orders (org_id, property_id, reservation_id, guest_id, items, total_cents, currency,
    status, payment, offer_impression_id, client_ref, service_date)
  values (r.org_id, r.property_id, r.id, r.guest_id,
    jsonb_build_array(jsonb_build_object('offer_id', o.id, 'name', o.name, 'quantity', p_quantity, 'unit_price_cents', o.price_cents)),
    v_total, r.currency, 'requested', p_payment, null, p_ref, p_date)
  returning id into v_order;
  perform public.folio_charge(r.id, 'order', o.name, p_quantity, o.price_cents, 'order:' || v_order,
    null, null, null, p_date);
  update public.offer_impressions set accepted = true, accepted_at = now(), revenue_cents = v_total
  where id = p_impression_id and offer_id = o.id and reservation_id = r.id and not coalesce(accepted, false);
  if found then update public.orders set offer_impression_id = p_impression_id where id = v_order; end if;
  return v_order;
end;
$$;

-- Anular un pedido: lo saca de la cuenta con un ajuste que deja el motivo. Nunca borra el cargo.
create or replace function public.cancel_guest_order(p_order_id uuid, p_reason text, p_user uuid)
returns void language plpgsql set search_path to '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if o.id is null then raise exception 'pedido_inexistente'; end if;
  if o.status = 'cancelled' then return; end if;
  if o.status = 'delivered' then raise exception 'pedido_entregado'; end if;
  if o.reservation_id is not null and exists (
    select 1 from public.folio_items i join public.folios f on f.id = i.folio_id
    where f.reservation_id = o.reservation_id and i.source_ref = 'order:' || o.id
  ) then
    perform public.folio_charge(o.reservation_id, 'adjustment', 'Pedido anulado', 1, -o.total_cents,
      'order-cancel:' || o.id, null, coalesce(nullif(trim(p_reason), ''), 'Pedido anulado'), p_user);
  end if;
  update public.orders set status = 'cancelled' where id = o.id;
  update public.offer_impressions set accepted = false, accepted_at = null, revenue_cents = 0
  where id = o.offer_impression_id;
  update public.tasks set status = 'cancelled'
  where property_id = o.property_id and source_ref = 'order:' || o.id and status in ('open', 'in_progress');
end;
$$;

-- Lo que aprendió cada oferta: mostradas y aceptadas, por segmento y ventana.
create or replace function public.offer_learning(p_property_id uuid)
returns table (offer_id uuid, segment text, "window" public.offer_window, shown bigint, accepted bigint)
language sql stable set search_path to '' as $$
  select i.offer_id, coalesce(i.segment, ''), i."window", count(*), count(*) filter (where i.accepted)
  from public.offer_impressions i
  where i.property_id = p_property_id
  group by 1, 2, 3;
$$;

-- Punto de partida cuando un hotel tiene pocos datos: tasa por categoría y ventana de toda la cartera
-- (sin datos de demostración ni nombres de hoteles).
create or replace function public.offer_priors()
returns table (category public.offer_category, "window" public.offer_window, shown bigint, accepted bigint)
language sql stable set search_path to '' as $$
  select o.category, i."window", count(*), count(*) filter (where i.accepted)
  from public.offer_impressions i
  join public.offers o on o.id = i.offer_id
  join public.properties p on p.id = i.property_id and not p.is_demo
  group by 1, 2;
$$;

revoke all on function public.place_guest_order(uuid, uuid, int, text, text, date, uuid) from public, anon, authenticated;
revoke all on function public.cancel_guest_order(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.offer_units_taken(uuid, date) from public, anon, authenticated;
revoke all on function public.offer_learning(uuid) from public, anon, authenticated;
revoke all on function public.offer_priors() from public, anon, authenticated;
grant execute on function public.place_guest_order(uuid, uuid, int, text, text, date, uuid) to service_role;
grant execute on function public.cancel_guest_order(uuid, text, uuid) to service_role;
grant execute on function public.offer_units_taken(uuid, date) to service_role;
grant execute on function public.offer_learning(uuid) to service_role;
grant execute on function public.offer_priors() to service_role;
