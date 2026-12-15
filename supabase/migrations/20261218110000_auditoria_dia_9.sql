-- Día 9 (tercera parte): arreglos de la auditoría de seguridad.

-- 1. Una factura la emite un solo pedido a la vez.
alter table public.invoices add column issuing_until timestamptz;

create or replace function public.draft_invoice(p_reservation_id uuid, p_request_id uuid, p_data jsonb, p_user uuid default null)
returns uuid language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v_id uuid;
  v_related public.invoices;
  v_env text := p_data ->> 'environment';
  v_sim boolean := (p_data ->> 'simulated')::boolean;
  v_total bigint := (p_data ->> 'total_cents')::bigint;
  v_done bigint;
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found then raise exception 'reserva_inexistente'; end if;
  select id into v_id from public.invoices where request_id = p_request_id;
  if v_id is not null then return v_id; end if;
  if v_total is null or v_total <= 0 then raise exception 'monto_invalido'; end if;

  if p_data ->> 'related_invoice_id' is not null then
    select * into v_related from public.invoices where id = (p_data ->> 'related_invoice_id')::uuid and reservation_id = r.id;
    if not found or v_related.status <> 'issued' or v_related.total_cents <> v_total or v_related.related_invoice_id is not null then
      raise exception 'nota_invalida';
    end if;
    if exists (select 1 from public.invoices where related_invoice_id = v_related.id and status <> 'failed') then
      raise exception 'nota_repetida';
    end if;
  else
    if r.status not in ('confirmed', 'checked_in', 'checked_out') then raise exception 'estado_invalido'; end if;
    select coalesce(sum(case when invoice_type::text like 'NC%' then -total_cents else total_cents end), 0) into v_done
    from public.invoices where reservation_id = r.id and status <> 'failed' and environment = v_env and simulated = v_sim
      -- Una nota de crédito descuenta recién cuando ARCA la autorizó.
      and (invoice_type::text not like 'NC%' or status = 'issued');
    if v_done + v_total > r.total_cents then raise exception 'factura_excede'; end if;
  end if;

  insert into public.invoices (org_id, property_id, folio_id, reservation_id, invoice_type, point_of_sale, customer_tax_id,
    customer_name, customer_tax_condition, customer_doc_type, net_cents, vat_cents, total_cents, environment, simulated, status,
    related_invoice_id, raw, request_id, service_from, service_to, created_by)
  values (r.org_id, r.property_id, (select id from public.folios where reservation_id = r.id and kind = 'main'), r.id,
    (p_data ->> 'invoice_type')::public.invoice_type, (p_data ->> 'point_of_sale')::int, p_data ->> 'customer_tax_id',
    p_data ->> 'customer_name', p_data ->> 'customer_tax_condition', (p_data ->> 'customer_doc_type')::int,
    (p_data ->> 'net_cents')::bigint, (p_data ->> 'vat_cents')::bigint, v_total, v_env, v_sim, 'draft',
    (p_data ->> 'related_invoice_id')::uuid, p_data -> 'raw', p_request_id, r.check_in, r.check_out, p_user)
  returning id into v_id;
  return v_id;
end;
$$;

-- 2. Seña y cobro de mostrador conviven: cada pago suma una sola vez, con la reserva bloqueada.
create or replace function public.apply_quote_payment(p_payment_id uuid, p_reservation_id uuid)
returns void language plpgsql set search_path = '' as $$
declare
  r public.reservations;
  v public.payments;
begin
  select * into r from public.reservations where id = p_reservation_id for update;
  if not found then raise exception 'reserva_inexistente'; end if;
  select * into v from public.payments where id = p_payment_id for update;
  if not found or v.org_id <> r.org_id or v.currency <> r.currency or v.status <> 'approved' then raise exception 'pago_invalido'; end if;
  if v.reservation_id is not null then return; end if;
  update public.payments set reservation_id = r.id where id = v.id;
  update public.reservations set paid_cents = paid_cents + v.amount_cents where id = r.id;
end;
$$;
revoke execute on function public.apply_quote_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.apply_quote_payment(uuid, uuid) to service_role;

-- 3. Archivos de fichas que ya no usa nadie: la ruta queda anotada en la misma transacción y una
-- tarea los borra del depósito. Sin políticas: la ve solo el servidor.
create table public.guest_file_trash (
  path text primary key,
  created_at timestamptz not null default now()
);
alter table public.guest_file_trash enable row level security;
revoke all on public.guest_file_trash from anon, authenticated;

create or replace function public.trash_guest_files()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.guest_file_trash (path)
  select x from unnest(array[old.document_photo_path, old.signature_path]) x
  where x is not null
    and (tg_op = 'DELETE' or (x is distinct from new.document_photo_path and x is distinct from new.signature_path))
  on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.trash_guest_files() from public, anon, authenticated;
create trigger guest_registrations_trash after update or delete on public.guest_registrations
  for each row execute function public.trash_guest_files();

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
  -- El huésped completa una sola vez: si ya hay ficha, la corrige recepción.
  if p_via = 'online' and exists (select 1 from public.guest_registrations where reservation_id = r.id) then
    raise exception 'ficha_completa';
  end if;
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

-- 4. El rol vale en el alojamiento donde se dio: quien es recepción en uno y limpieza en otro no
-- ve la caja ni los documentos del segundo.
create or replace function public.my_property_ids_as(p_roles public.member_role[])
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.properties p
  where exists (
    select 1 from public.memberships m
    where m.user_id = auth.uid() and m.org_id = p.org_id and m.role = any(p_roles)
      and (m.property_id is null or m.property_id = p.id)
  ) or exists (
    select 1 from public.agency_clients ac join public.memberships m on m.org_id = ac.agency_org_id
    where ac.client_org_id = p.org_id and m.user_id = auth.uid() and m.role in ('agency_admin', 'agency_analyst')
  )
$$;
revoke execute on function public.my_property_ids_as(public.member_role[]) from public, anon;
grant execute on function public.my_property_ids_as(public.member_role[]) to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['cash_sessions', 'folios', 'payments', 'invoices', 'guest_registrations', 'daily_closes', 'reservations', 'inventory_blocks'] loop
    execute format(
      'alter policy %I on public.%I using (property_id is null or property_id in (select public.my_property_ids_as(%L)))',
      t || '_property', t,
      case when t in ('reservations', 'inventory_blocks', 'guest_registrations') then '{owner,manager,reception,sales}' else '{owner,manager,reception}' end);
  end loop;
end $$;

create or replace function public.can_view_guest_docs(p_org uuid, p_property uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m join public.properties p on p.id = p_property and p.org_id = m.org_id
    where m.user_id = auth.uid() and m.org_id = p_org and m.role in ('owner', 'manager', 'reception')
      and (m.property_id is null or m.property_id = p_property)
  )
$$;

-- 5. Limpieza y mantenimiento: ven solo sus tareas y cambian estados solo desde el panel, que
-- controla permisos y deja registro.
drop policy tasks_insert on public.tasks;
drop policy tasks_update on public.tasks;
drop policy tasks_delete on public.tasks;
create policy tasks_ops_only on public.tasks as restrictive for select to authenticated
  using (type::text in ('housekeeping', 'maintenance') or public.can_read(org_id, 'business'));

do $$
declare
  w text := 'public.can_read(org_id, ''ops'') and public.has_org_role(org_id, ''{owner,manager,agency_admin}''::public.member_role[])';
begin
  execute format('alter policy units_insert on public.units with check (%s)', w);
  execute format('alter policy units_update on public.units using (%s) with check (%s)', w, w);
  execute format('alter policy units_delete on public.units using (%s)', w);
end $$;

-- 6. El registro de actividad puede nombrar huéspedes y saldos: no lo lee limpieza ni mantenimiento.
alter policy audit_log_select on public.audit_log
  using (public.can_read(org_id, 'business') or public.has_direct_role(org_id, '{agency_admin,agency_analyst}'::public.member_role[]));

-- 7. El cierre muestra ingresos y tarifa promedio: igual que los indicadores, es de gerencia.
alter policy daily_closes_select on public.daily_closes using (public.can_read(org_id, 'management'));
