-- Día 2: Vault exige descripción (no nula). store_secret usa '' si no se pasa una.
create or replace function public.store_secret(p_secret text, p_name text, p_description text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = p_name;
  if v_id is null then
    select vault.create_secret(p_secret, p_name, coalesce(p_description, '')) into v_id;
  else
    perform vault.update_secret(v_id, p_secret, p_name, coalesce(p_description, ''));
  end if;
  return v_id;
end;
$$;
revoke execute on function public.store_secret(text, text, text) from public, anon, authenticated;
grant execute on function public.store_secret(text, text, text) to service_role;
