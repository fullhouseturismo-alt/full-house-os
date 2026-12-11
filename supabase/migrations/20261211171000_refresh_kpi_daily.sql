-- Día 2: guarda en kpi_daily los KPI calculados por analytics.v_kpi_daily para un rango de fechas.
-- La usa la tarea nocturna (día 17) y la carga de la demo. Solo el rol de servicio.
create or replace function public.refresh_kpi_daily(p_property_id uuid, p_from date, p_to date)
returns int language plpgsql set search_path = '' as $$
declare
  v_rows int;
begin
  insert into public.kpi_daily (
    org_id, property_id, date, units_available, units_sold, room_revenue_cents, extras_revenue_cents,
    adr_cents, occupancy, revpar_cents, trevpar_cents, ad_spend_cents, direct_bookings, ota_bookings,
    commission_cents, commission_avoided_cents
  )
  select org_id, property_id, date, units_available, units_sold, room_revenue_cents, extras_revenue_cents,
    adr_cents, occupancy, revpar_cents, trevpar_cents, ad_spend_cents, direct_bookings, ota_bookings,
    commission_cents, commission_avoided_cents
  from analytics.v_kpi_daily
  where property_id = p_property_id and date between p_from and p_to
  on conflict (property_id, date) do update set
    units_available = excluded.units_available, units_sold = excluded.units_sold,
    room_revenue_cents = excluded.room_revenue_cents, extras_revenue_cents = excluded.extras_revenue_cents,
    adr_cents = excluded.adr_cents, occupancy = excluded.occupancy, revpar_cents = excluded.revpar_cents,
    trevpar_cents = excluded.trevpar_cents, ad_spend_cents = excluded.ad_spend_cents,
    direct_bookings = excluded.direct_bookings, ota_bookings = excluded.ota_bookings,
    commission_cents = excluded.commission_cents, commission_avoided_cents = excluded.commission_avoided_cents;
  get diagnostics v_rows = row_count;
  return v_rows;
end;
$$;
revoke execute on function public.refresh_kpi_daily(uuid, date, date) from public, anon, authenticated;
grant execute on function public.refresh_kpi_daily(uuid, date, date) to service_role;
