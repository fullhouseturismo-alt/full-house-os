-- Corrige la lectura de alojamientos recién creados: la política de properties no puede
-- buscar la fila en la tabla (dentro del mismo insert todavía no se ve), así que recibe
-- org_id e id directamente.
create or replace function public.can_see_property(p_org uuid, p_property uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships m
    where m.user_id = auth.uid() and m.org_id = p_org
      and (m.property_id is null or m.property_id = p_property)
  ) or exists (
    select 1 from agency_clients ac join memberships m on m.org_id = ac.agency_org_id
    where ac.client_org_id = p_org and m.user_id = auth.uid()
      and m.role in ('agency_admin', 'agency_analyst')
  )
$$;
revoke execute on function public.can_see_property(uuid, uuid) from public, anon;
grant execute on function public.can_see_property(uuid, uuid) to authenticated;

alter policy properties_select on public.properties
  using (public.can_see_property(org_id, id));
