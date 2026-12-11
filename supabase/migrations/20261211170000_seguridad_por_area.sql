-- Día 2: seguridad por área y ayuda para crear tablas de negocio.
--
-- can_read(org, área) decide quién lee qué dentro de una organización:
--   ops        todos los miembros (limpieza y mantenimiento incluidos) y la agencia que la opera
--   business   dueño, encargado, recepción, ventas y la agencia (huéspedes, conversaciones, reservas)
--   marketing  dueño, encargado, ventas y la agencia (pauta, campañas, costos de IA); recepción no
--   finance    dueño, encargado, recepción y la agencia solo con acceso completo (cuentas, caja, facturas)
--   management dueño, encargado y la agencia solo con acceso completo (costos, ingresos totales)
--
-- private.org_table(tabla, área, roles que escriben) activa RLS, pone el trigger de updated_at
-- y crea las políticas: lee quien tiene el área; escribe quien además tiene uno de esos roles.
-- Sin roles de escritura, la tabla solo la escriben webhooks y tareas (clave secreta).

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function public.can_read(target uuid, area text)
returns boolean language sql stable security definer set search_path = public as $$
  select case area
    when 'ops' then public.has_org_access(target)
    when 'finance' then public.has_finance_access(target)
      or public.has_direct_role(target, array['reception']::member_role[])
    when 'management' then public.has_finance_access(target)
    else
      public.has_direct_role(
        target,
        case area
          when 'marketing' then array['owner', 'manager', 'sales']::member_role[]
          else array['owner', 'manager', 'reception', 'sales']::member_role[]
        end
      )
      or exists (
        select 1 from agency_clients ac join memberships m on m.org_id = ac.agency_org_id
        where ac.client_org_id = target and m.user_id = auth.uid()
          and m.role in ('agency_admin', 'agency_analyst')
      )
  end
$$;
revoke execute on function public.can_read(uuid, text) from public, anon;
grant execute on function public.can_read(uuid, text) to authenticated;

create or replace function private.org_table(
  p_table text,
  p_area text,
  p_write public.member_role[] default '{}'
)
returns void language plpgsql as $$
declare
  v_read text := format('public.can_read(org_id, %L)', p_area);
  v_write text;
begin
  execute format('alter table public.%I enable row level security', p_table);
  execute format('revoke all on public.%I from anon', p_table);
  execute format(
    'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
    p_table || '_updated_at', p_table
  );
  execute format(
    'create policy %I on public.%I for select to authenticated using (%s)',
    p_table || '_select', p_table, v_read
  );
  if cardinality(p_write) > 0 then
    v_write := format('%s and public.has_org_role(org_id, %L::public.member_role[])', v_read, p_write);
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (%s)',
      p_table || '_insert', p_table, v_write
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (%s) with check (%s)',
      p_table || '_update', p_table, v_write, v_write
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (%s)',
      p_table || '_delete', p_table, v_write
    );
  end if;
end;
$$;
