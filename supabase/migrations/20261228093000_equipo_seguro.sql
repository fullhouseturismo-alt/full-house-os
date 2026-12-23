-- Equipo: quién puede dar y sacar accesos, y que nadie pueda hacerse pasar por otro.

-- 1. El email del perfil identifica a la persona cuando la suman a un equipo. Si cada uno pudiera
--    cambiar el suyo, alguien podría poner el email del dueño y recibir su acceso.
revoke insert, update on public.profiles from authenticated;
grant update (full_name, phone_e164) on public.profiles to authenticated;

create unique index if not exists profiles_email_key on public.profiles (lower(email));

create or replace function public.sync_profile_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where user_id = new.id;
  return new;
end $$;
revoke all on function public.sync_profile_email() from public, anon, authenticated;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- 2. Un dueño limitado a un alojamiento no puede dar accesos de toda la empresa (ni a sí mismo).
create or replace function public.can_manage_team(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.memberships m
    where m.user_id = auth.uid() and m.org_id = p_org and m.property_id is null
      and m.role in ('owner', 'agency_admin')
  ) or exists (
    select 1 from public.agency_clients ac
    join public.memberships m on m.org_id = ac.agency_org_id
    where ac.client_org_id = p_org and m.user_id = auth.uid() and m.role = 'agency_admin'
  )
$$;
revoke all on function public.can_manage_team(uuid) from public, anon;
grant execute on function public.can_manage_team(uuid) to authenticated, service_role;

drop policy memberships_insert on public.memberships;
drop policy memberships_update on public.memberships;
drop policy memberships_delete on public.memberships;

create policy memberships_insert on public.memberships for insert to authenticated
  with check (
    public.can_manage_team(org_id)
    and (role not in ('agency_admin', 'agency_analyst')
      or exists (select 1 from public.organizations o where o.id = org_id and o.kind = 'agency'))
    and (property_id is null
      or exists (select 1 from public.properties p where p.id = property_id and p.org_id = memberships.org_id))
  );
create policy memberships_update on public.memberships for update to authenticated
  using (public.can_manage_team(org_id))
  with check (
    public.can_manage_team(org_id)
    and (role not in ('agency_admin', 'agency_analyst')
      or exists (select 1 from public.organizations o where o.id = org_id and o.kind = 'agency'))
    and (property_id is null
      or exists (select 1 from public.properties p where p.id = property_id and p.org_id = memberships.org_id))
  );
create policy memberships_delete on public.memberships for delete to authenticated
  using (public.can_manage_team(org_id));
