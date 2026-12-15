-- Gasto de IA de un alojamiento desde una fecha, sumado en la base. Antes se traían las filas de
-- ai_runs y se sumaban en la app, pero Supabase devuelve como máximo 1000 filas por pedido: con
-- más corridas en el mes el gasto salía corto y el tope de presupuesto no frenaba.
create or replace function public.ai_spend_micros(p_property_id uuid, p_since timestamptz)
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(sum(r.cost_micros), 0)::bigint
    from public.ai_runs r
   where r.property_id = p_property_id
     and r.created_at >= p_since
$$;

create index if not exists ai_runs_property_created_idx
  on public.ai_runs (property_id, created_at desc);

revoke execute on function public.ai_spend_micros(uuid, timestamptz) from public, anon;
grant execute on function public.ai_spend_micros(uuid, timestamptz) to authenticated, service_role;
