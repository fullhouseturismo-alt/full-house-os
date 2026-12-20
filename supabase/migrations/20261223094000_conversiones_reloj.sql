-- La app y la base pueden tener unos segundos de diferencia de reloj. Si la app va atrasada, una
-- conversión recién encolada (fechada con el reloj de la base) quedaba para la vuelta siguiente.
-- Ahora se toma el más adelantado de los dos relojes.
create or replace function public.claim_conversions(p_limit integer default 50, p_property_id uuid default null, p_now timestamptz default now())
returns setof public.outbox
language sql security definer set search_path = '' as $$
  update public.outbox o
  set attempts = o.attempts + 1, next_attempt_at = greatest(p_now, now()) + interval '5 minutes'
  where o.id in (
    select c.id from public.outbox c
    where c.status in ('pending', 'failed')
      and c.next_attempt_at <= greatest(p_now, now())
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
