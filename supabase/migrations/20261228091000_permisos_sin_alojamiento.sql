-- Registros sin alojamiento (son de toda la empresa): no los ve quien trabaja en uno solo.
do $$
declare t text;
begin
  foreach t in array array['outbox', 'journey_runs', 'events', 'ai_runs'] loop
    execute format('alter policy %I on public.%I using (
      (property_id is null and not (select public.is_property_limited()))
      or property_id in (select public.my_property_ids()))', t || '_property', t);
  end loop;
end $$;

alter policy email_events_property on public.email_events
  using (not (select public.is_property_limited()) or exists (select 1 from public.email_sends x where x.id = send_id));
