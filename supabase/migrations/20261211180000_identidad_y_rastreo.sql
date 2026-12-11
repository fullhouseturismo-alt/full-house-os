-- Día 3: códigos de referencia de WhatsApp (ref:XXXX) y unión manual de fichas duplicadas.

-- Cada visitante de la web del hotel tiene un código corto. Cuando toca el botón de WhatsApp,
-- el código viaja en el texto del mensaje; al llegar el mensaje (día 4) se une la visita
-- anónima (UTM, IDs de clic) con el huésped que escribió.
create table public.tracking_refs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  code text not null check (code ~ '^[A-Z0-9]{4,8}$'),
  anonymous_id text not null,
  utm jsonb not null default '{}'::jsonb,
  click_ids jsonb not null default '{}'::jsonb,
  guest_id uuid references public.guests (id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, code)
);
create index tracking_refs_anonymous_idx on public.tracking_refs (org_id, anonymous_id);
select private.org_table('tracking_refs', 'business');

create index events_org_anonymous_idx on public.events (org_id, anonymous_id) where anonymous_id is not null;

-- Une la ficha p_secondary dentro de p_primary: mueve todo lo que apunta a la secundaria
-- (identidades, eventos, conversaciones, reservas, encuestas...), completa datos que falten,
-- marca la secundaria con merged_into y deja registro en audit_log.
create or replace function public.merge_guests(p_primary uuid, p_secondary uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_org2 uuid;
  v_secondary public.guests;
  r record;
begin
  select org_id into v_org from public.guests where id = p_primary and merged_into is null;
  select * into v_secondary from public.guests where id = p_secondary and merged_into is null;
  v_org2 := v_secondary.org_id;
  if v_org is null or v_org2 is null or v_org <> v_org2 or p_primary = p_secondary then
    raise exception 'No se pueden unir estas fichas' using errcode = '22023';
  end if;
  if not public.has_org_role(v_org, array['owner', 'manager', 'reception', 'sales', 'agency_admin']::public.member_role[]) then
    raise exception 'Sin permiso para unir fichas' using errcode = '42501';
  end if;

  for r in
    select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
    where c.contype = 'f' and c.confrelid = 'public.guests'::regclass
  loop
    execute format('update %s set %I = $1 where %I = $2', r.tbl, r.col, r.col) using p_primary, p_secondary;
  end loop;

  update public.guests g set
    first_name = coalesce(g.first_name, v_secondary.first_name),
    last_name = coalesce(g.last_name, v_secondary.last_name),
    display_name = coalesce(g.display_name, v_secondary.display_name),
    email = coalesce(g.email, v_secondary.email),
    phone_e164 = coalesce(g.phone_e164, v_secondary.phone_e164),
    city = coalesce(g.city, v_secondary.city),
    country = coalesce(g.country, v_secondary.country),
    birthday = coalesce(g.birthday, v_secondary.birthday),
    tags = (select array(select distinct unnest(g.tags || v_secondary.tags))),
    first_seen_at = least(g.first_seen_at, v_secondary.first_seen_at),
    last_seen_at = greatest(g.last_seen_at, v_secondary.last_seen_at),
    lifetime_value_cents = coalesce((
      select sum(total_cents) from public.reservations
      where guest_id = p_primary and status in ('confirmed', 'checked_in', 'checked_out')), 0),
    stays_count = (select count(*) from public.reservations where guest_id = p_primary and status = 'checked_out')
  where g.id = p_primary;

  -- La fila de la secundaria apunta a la primaria (por el bucle de arriba ya quedó merged_into).
  update public.guests set merged_into = p_primary, lifetime_value_cents = 0, stays_count = 0
  where id = p_secondary;

  insert into public.audit_log (org_id, user_id, action, entity, entity_id, diff)
  values (v_org, auth.uid(), 'guest.merge', 'guests', p_primary,
    jsonb_build_object('merged_guest_id', p_secondary, 'merged_name', v_secondary.display_name));
end;
$$;
revoke execute on function public.merge_guests(uuid, uuid) from public, anon;
grant execute on function public.merge_guests(uuid, uuid) to authenticated;
