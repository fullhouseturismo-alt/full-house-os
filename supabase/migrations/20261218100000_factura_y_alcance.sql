-- Día 9 (segunda parte): alcance por alojamiento calculado una vez por consulta, y borrador de
-- factura con tope: nunca se factura más que el total de la estadía.

create or replace function public.my_property_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select p.id from public.properties p where public.has_property_access(p.id)
$$;
revoke execute on function public.my_property_ids() from public, anon;
grant execute on function public.my_property_ids() to authenticated, service_role;

do $$
declare t text;
begin
  foreach t in array array['units', 'tasks', 'housekeeping_logs', 'cash_sessions', 'folios', 'payments', 'invoices',
    'guest_registrations', 'daily_closes', 'reservations', 'inventory_blocks'] loop
    execute format('drop policy if exists %I on public.%I', t || '_property', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated
       using (property_id is null or property_id in (select public.my_property_ids()))', t || '_property', t);
  end loop;
end $$;

-- Los borradores todavía no tienen número, y las facturas simuladas no comparten numeración con
-- las que autoriza ARCA.
alter table public.invoices drop constraint if exists invoices_property_id_environment_invoice_type_point_of_sale_key;
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.invoices'::regclass and contype = 'u'
    and pg_get_constraintdef(oid) like '%point_of_sale%' loop
    execute format('alter table public.invoices drop constraint %I', c);
  end loop;
end $$;
create unique index invoices_number_key on public.invoices (property_id, environment, simulated, invoice_type, point_of_sale, number)
  where number is not null;
create unique index invoices_one_credit_note on public.invoices (related_invoice_id) where related_invoice_id is not null and status <> 'failed';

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
    from public.invoices where reservation_id = r.id and status <> 'failed' and environment = v_env and simulated = v_sim;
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
revoke execute on function public.draft_invoice(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.draft_invoice(uuid, uuid, jsonb, uuid) to service_role;
