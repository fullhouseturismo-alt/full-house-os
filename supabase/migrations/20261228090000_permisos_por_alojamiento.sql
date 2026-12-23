-- Permisos, en dos partes:
-- 1) Velocidad: los permisos se calculan una vez por consulta y no una vez por fila. El acceso es el mismo.
-- 2) Quien trabaja en un solo alojamiento ve solo ese, en todas las tablas (antes, solo en algunas).

-- 1. Listas de organizaciones según permiso ---------------------------------------------------
create function public.readable_orgs(p_area text) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o from public.user_org_ids() o where public.can_read(o, p_area)
$$;

create function public.orgs_with_role(p_roles public.member_role[]) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select o from public.user_org_ids() o where public.has_org_role(o, p_roles)
$$;

revoke execute on function public.readable_orgs(text), public.orgs_with_role(public.member_role[]) from public, anon;
grant execute on function public.readable_orgs(text), public.orgs_with_role(public.member_role[]) to authenticated, service_role;

-- Mismo resultado que antes, sin recorrer todos los alojamientos de la base.
create or replace function public.my_property_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.memberships m
  join public.properties p on p.org_id = m.org_id and (m.property_id is null or m.property_id = p.id)
  where m.user_id = auth.uid()
  union
  select p.id from public.memberships m
  join public.agency_clients ac on ac.agency_org_id = m.org_id
  join public.properties p on p.org_id = ac.client_org_id
  where m.user_id = auth.uid() and m.role in ('agency_admin', 'agency_analyst')
$$;

create or replace function public.my_property_ids_as(p_roles public.member_role[]) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id from public.memberships m
  join public.properties p on p.org_id = m.org_id and (m.property_id is null or m.property_id = p.id)
  where m.user_id = auth.uid() and m.role = any(p_roles)
  union
  select p.id from public.memberships m
  join public.agency_clients ac on ac.agency_org_id = m.org_id
  join public.properties p on p.org_id = ac.client_org_id
  where m.user_id = auth.uid() and m.role in ('agency_admin', 'agency_analyst')
$$;

do $$
declare
  r record;
  v_qual text;
  v_check text;
begin
  for r in
    select tablename, policyname, qual, with_check from pg_policies
    where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') like '%can_read(org_id%'
  loop
    v_qual := regexp_replace(regexp_replace(r.qual,
      'has_org_role\(org_id, (''[^'']*''::member_role\[\])\)', '(org_id in (select public.orgs_with_role(\1)))', 'g'),
      'can_read\(org_id, (''[a-z]+''::text)\)', '(org_id in (select public.readable_orgs(\1)))', 'g');
    v_check := regexp_replace(regexp_replace(r.with_check,
      'has_org_role\(org_id, (''[^'']*''::member_role\[\])\)', '(org_id in (select public.orgs_with_role(\1)))', 'g'),
      'can_read\(org_id, (''[a-z]+''::text)\)', '(org_id in (select public.readable_orgs(\1)))', 'g');
    execute format('alter policy %I on public.%I %s %s', r.policyname, r.tablename,
      case when v_qual is not null then 'using (' || v_qual || ')' else '' end,
      case when v_check is not null then 'with check (' || v_check || ')' else '' end);
  end loop;
end $$;

-- 2. Un alojamiento por persona, en todas las tablas ------------------------------------------
do $$
declare t text;
begin
  for t in
    select k.relname from pg_class k
    join pg_attribute a on a.attrelid = k.oid and a.attname = 'property_id' and a.attnum > 0 and not a.attisdropped
    where k.relnamespace = 'public'::regnamespace and k.relkind = 'r'
      and k.relname <> 'memberships' -- su dueño administra al equipo de todos sus alojamientos
      and exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = k.relname)
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = k.relname
        and p.permissive = 'RESTRICTIVE' and p.policyname = k.relname || '_property')
  loop
    execute format('create policy %I on public.%I as restrictive for all to authenticated
      using (property_id is null or property_id in (select public.my_property_ids()))', t || '_property', t);
  end loop;
end $$;

-- Tablas hijas, sin property_id propio: se ven si se ve la tabla madre. Solo se revisa fila por fila
-- a quien tiene el acceso limitado a un alojamiento.
create function public.is_property_limited() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m where m.user_id = auth.uid() and m.property_id is not null)
$$;
revoke execute on function public.is_property_limited() from public, anon;
grant execute on function public.is_property_limited() to authenticated, service_role;

create policy messages_property on public.messages as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.conversations c where c.id = conversation_id));
create policy ad_campaigns_property on public.ad_campaigns as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.ad_accounts a where a.id = ad_account_id));
create policy ad_sets_property on public.ad_sets as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.ad_campaigns c where c.id = campaign_id));
create policy ads_property on public.ads as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.ad_sets s where s.id = ad_set_id));
create policy ad_insights_daily_property on public.ad_insights_daily as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.ad_accounts a where a.id = ad_account_id));
create policy ad_reach_periods_property on public.ad_reach_periods as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.ad_accounts a where a.id = ad_account_id));
create policy rule_runs_property on public.rule_runs as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.automation_rules x where x.id = rule_id));
create policy retargeting_members_property on public.retargeting_members as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or exists (select 1 from public.retargeting_audiences x where x.id = audience_id));
create policy email_events_property on public.email_events as restrictive for all to authenticated
  using (not (select public.is_property_limited()) or send_id is null or exists (select 1 from public.email_sends x where x.id = send_id));

-- Archivos: los del chat, si se ve el mensaje; los creativos, si se ve el alojamiento.
create index messages_media_path_idx on public.messages (media_path) where media_path is not null;
create policy "media: solo de tus alojamientos" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'media' or not (select public.is_property_limited())
    or exists (select 1 from public.messages m where m.media_path = name));
create policy "creatives: solo de tus alojamientos" on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'creatives' or (storage.foldername(name))[2] in (select x::text from public.my_property_ids() x));

update storage.buckets set allowed_mime_types = array['application/octet-stream'] where id = 'guest-docs';

-- 3. Nada queda abierto sin sesión ------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke execute on function public.rls_auto_enable(), public.refresh_folio_balance(), public.set_updated_at(),
  public.sync_reservation_units_active() from public, anon, authenticated;
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke execute on functions from anon;
