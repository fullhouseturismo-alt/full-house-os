-- Día 14: números del panel "Contacto y viaje" de un alojamiento, desde una fecha.
-- Contactos enviados por canal y semana, rechazados y frenados por motivo, pedidos por fuente,
-- costo de WhatsApp del mes, reservas que llegaron hasta 14 días después de un contacto (se
-- atribuyen al último contacto), bajas, y los huéspedes con más presión de contacto.
create or replace function public.contact_panel(p_property_id uuid, p_from timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_org uuid;
  v_tz text;
  v_threshold numeric;
  v_month timestamptz;
  out jsonb;
begin
  select org_id, timezone into v_org, v_tz from public.properties where id = p_property_id;
  if v_org is null or not (public.can_read(v_org, 'marketing') and public.can_see_property(v_org, p_property_id)) then
    raise exception 'sin permiso' using errcode = '42501';
  end if;
  select coalesce((select pressure_threshold from public.contact_policies where property_id = p_property_id), 6)
    into v_threshold;
  v_month := (date_trunc('month', now() at time zone v_tz)) at time zone v_tz;

  select jsonb_build_object(
    'by_week', coalesce((
      select jsonb_agg(jsonb_build_object('week', w, 'channel', channel, 'n', n) order by w, channel)
      from (
        select (date_trunc('week', send_at at time zone v_tz))::date as w, channel::text as channel, count(*)::int as n
        from public.contact_log
        where property_id = p_property_id and decision = 'sent' and send_at >= p_from
        group by 1, 2
      ) x), '[]'::jsonb),
    'reasons', coalesce((
      select jsonb_agg(jsonb_build_object('reason', reason, 'decision', decision, 'n', n) order by n desc)
      from (
        select reason, decision, count(*)::int as n
        from public.contact_log
        where property_id = p_property_id and decision in ('rejected', 'cancelled') and created_at >= p_from
        group by 1, 2
      ) x), '[]'::jsonb),
    'by_source', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'sent', sent, 'scheduled', scheduled, 'rejected', rejected) order by source)
      from (
        select source,
          count(*) filter (where decision = 'sent')::int as sent,
          count(*) filter (where decision = 'scheduled')::int as scheduled,
          count(*) filter (where decision in ('rejected', 'cancelled'))::int as rejected
        from public.contact_log
        where property_id = p_property_id and created_at >= p_from
        group by 1
      ) x), '[]'::jsonb),
    'whatsapp_cost_micros', coalesce((
      select sum(m.cost_micros)::bigint
      from public.messages m join public.conversations c on c.id = m.conversation_id
      where c.property_id = p_property_id and m.direction = 'outbound' and m.created_at >= v_month), 0),
    'whatsapp_paid', coalesce((
      select count(*)::int
      from public.messages m join public.conversations c on c.id = m.conversation_id
      where c.property_id = p_property_id and m.direction = 'outbound' and m.created_at >= v_month
        and coalesce(m.cost_micros, 0) > 0), 0),
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'channel', channel, 'n', n, 'revenue_cents', revenue) order by n desc)
      from (
        select l.source, l.channel::text as channel, count(*)::int as n, sum(r.total_cents)::bigint as revenue
        from public.reservations r
        cross join lateral (
          select cl.source, cl.channel from public.contact_log cl
          where cl.guest_id = r.guest_id and cl.property_id = p_property_id and cl.decision = 'sent'
            and cl.purpose in ('marketing', 'relationship')
            and cl.send_at <= r.created_at and cl.send_at > r.created_at - interval '14 days'
            -- Una estadía que empezó antes del mensaje no la trajo el mensaje (ej. una importada tarde).
            and r.check_in >= (cl.send_at at time zone v_tz)::date
          order by cl.send_at desc limit 1
        ) l
        where r.property_id = p_property_id and r.created_at >= p_from and r.status <> 'cancelled'
        group by 1, 2
      ) x), '[]'::jsonb),
    'unsubscribes', coalesce((
      select jsonb_agg(jsonb_build_object('channel', channel, 'n', n))
      from (
        select s.channel, count(*)::int as n
        from public.suppressions s
        where s.org_id = v_org and s.created_at >= p_from and s.reason <> 'bounce'
          and exists (select 1 from public.contact_log cl where cl.guest_id = s.guest_id and cl.property_id = p_property_id)
        group by 1
      ) x), '[]'::jsonb),
    'emails_sent', (
      select count(*)::int from public.contact_log
      where property_id = p_property_id and decision = 'sent' and channel in ('email', 'whatsapp_invite') and send_at >= p_from),
    'pressure_threshold', v_threshold,
    'pressure', coalesce((
      select jsonb_agg(jsonb_build_object('guest_id', guest_id, 'name', name, 'pressure', pressure, 'last', last) order by pressure desc)
      from (
        select l.guest_id, coalesce(g.display_name, trim(coalesce(g.first_name, '') || ' ' || coalesce(g.last_name, ''))) as name,
          greatest(0, round(sum(
            case l.channel
              when 'whatsapp_template_marketing' then 3 when 'whatsapp_invite' then 2
              when 'whatsapp_session' then 1.5 when 'email' then 1 when 'retargeting' then 0.5 else 1 end
            * case when l.send_at > now() - interval '7 days' then 2 else 1 end)
            - 2 * count(*) filter (where l.outcome in ('replied', 'booked')), 2)) as pressure,
          max(l.send_at) as last
        from public.contact_log l join public.guests g on g.id = l.guest_id
        where l.property_id = p_property_id and l.decision = 'sent' and l.purpose = 'marketing'
          and l.send_at > now() - interval '30 days' and l.send_at <= now()
        group by 1, 2
        order by pressure desc
        limit 10
      ) x), '[]'::jsonb),
    'over_threshold', (
      select count(*)::int from (
        select l.guest_id
        from public.contact_log l
        where l.property_id = p_property_id and l.decision = 'sent' and l.purpose = 'marketing'
          and l.send_at > now() - interval '30 days' and l.send_at <= now()
        group by 1
        having sum(case l.channel
              when 'whatsapp_template_marketing' then 3 when 'whatsapp_invite' then 2
              when 'whatsapp_session' then 1.5 when 'email' then 1 when 'retargeting' then 0.5 else 1 end
            * case when l.send_at > now() - interval '7 days' then 2 else 1 end)
          - 2 * count(*) filter (where l.outcome in ('replied', 'booked')) >= v_threshold
      ) y)
  ) into out;
  return out;
end;
$$;
revoke execute on function public.contact_panel(uuid, timestamptz) from public, anon;
grant execute on function public.contact_panel(uuid, timestamptz) to authenticated;
