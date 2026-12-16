-- Día 11: circuito cerrado de conversiones. El outbox sabe de qué alojamiento es cada envío, se toma
-- por lotes sin que dos procesos agarren lo mismo, y el panel lee la salud con dos funciones.

alter table public.outbox
  add column property_id uuid references public.properties (id) on delete cascade,
  add column simulated boolean not null default false;
create index outbox_property_idx on public.outbox (property_id, created_at desc) where property_id is not null;

-- Toma lo que toca mandar y lo reserva 5 minutos: si el proceso se corta, vuelve solo a la cola.
create or replace function public.claim_conversions(
  p_limit int default 50,
  p_property_id uuid default null,
  p_now timestamptz default now()
)
returns setof public.outbox language sql security definer set search_path = '' as $$
  update public.outbox o
  set attempts = o.attempts + 1, next_attempt_at = p_now + interval '5 minutes'
  where o.id in (
    select c.id from public.outbox c
    where c.status in ('pending', 'failed')
      and c.next_attempt_at <= p_now
      and c.kind in ('meta_capi_web', 'meta_capi_messaging', 'google_click_conversion',
                     'google_enhanced_conversion', 'tiktok_event', 'ga4_event')
      and c.property_id is not null
      and (p_property_id is null or c.property_id = p_property_id)
    order by c.next_attempt_at
    limit least(greatest(p_limit, 1), 200)
    for update skip locked
  )
  returning o.*
$$;
revoke execute on function public.claim_conversions(int, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.claim_conversions(int, uuid, timestamptz) to service_role;

-- Cuántas conversiones hay por plataforma y estado. Corre con los permisos de quien la llama (RLS).
create or replace function public.conversion_health(p_property_id uuid, p_since timestamptz)
returns table (kind public.outbox_kind, status public.outbox_status, simulated boolean, total bigint, last_sent_at timestamptz)
language sql stable set search_path = '' as $$
  select o.kind, o.status, o.simulated, count(*), max(o.sent_at)
  from public.outbox o
  where o.property_id = p_property_id and o.created_at >= p_since
    and o.kind in ('meta_capi_web', 'meta_capi_messaging', 'google_click_conversion',
                   'google_enhanced_conversion', 'tiktok_event', 'ga4_event')
  group by 1, 2, 3
$$;

-- De las consultas nuevas de cada canal, cuántas llegaron con el ID de clic de un anuncio.
create or replace function public.click_id_coverage(p_property_id uuid, p_since timestamptz)
returns table (channel text, leads bigint, with_click_id bigint)
language sql stable set search_path = '' as $$
  select coalesce(c.channel::text, 'web'), count(*),
    count(*) filter (where exists (
      select 1 from public.guest_identities g
      where g.guest_id = o.guest_id and g.org_id = o.org_id
        and g.kind in ('fbclid', 'gclid', 'ttclid', 'ctwa_clid')
    ) or exists (
      select 1 from public.events e
      where e.guest_id = o.guest_id and e.org_id = o.org_id and e.click_ids ?| array['gbraid', 'wbraid']
    ))
  from public.opportunities o
  left join public.conversations c on c.id = o.conversation_id
  where o.property_id = p_property_id and o.created_at >= p_since
  group by 1
$$;
revoke execute on function public.conversion_health(uuid, timestamptz) from public, anon;
revoke execute on function public.click_id_coverage(uuid, timestamptz) from public, anon;
grant execute on function public.conversion_health(uuid, timestamptz) to authenticated, service_role;
grant execute on function public.click_id_coverage(uuid, timestamptz) to authenticated, service_role;
