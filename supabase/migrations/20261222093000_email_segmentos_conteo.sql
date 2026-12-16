-- Cuántos son los de un segmento y a cuántos se les puede escribir, con el motivo del resto.
create or replace function public.segment_summary(p_property_id uuid, p_rules jsonb)
returns table (total int, reachable int, no_consent int, suppressed int, no_email int)
language sql stable set search_path = '' as $$
  select count(*)::int,
    (count(*) filter (where s.block_reason is null))::int,
    (count(*) filter (where s.block_reason = 'no_consent'))::int,
    (count(*) filter (where s.block_reason = 'suppressed'))::int,
    (count(*) filter (where s.block_reason = 'no_email'))::int
  from public.segment_guests(p_property_id, p_rules) s
$$;
revoke execute on function public.segment_summary(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.segment_summary(uuid, jsonb) to authenticated, service_role;
