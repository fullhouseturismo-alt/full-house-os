-- Día 15, ofertas: el viaje del huésped también ofrece por email, y la web de reservas muestra todas
-- las ofertas juntas (no una por vez), así que no sirve para estimar cuánto se acepta cada una.
alter table public.offer_impressions drop constraint offer_impressions_channel_check;
alter table public.offer_impressions add constraint offer_impressions_channel_check
  check (channel in ('whatsapp', 'guest_app', 'web', 'email'));

create or replace function public.offer_learning(p_property_id uuid)
returns table (offer_id uuid, segment text, "window" public.offer_window, shown bigint, accepted bigint)
language sql stable set search_path to '' as $$
  select i.offer_id, coalesce(i.segment, ''), i."window", count(*), count(*) filter (where i.accepted)
  from public.offer_impressions i
  where i.property_id = p_property_id and i.channel <> 'web'
  group by 1, 2, 3;
$$;

create or replace function public.offer_priors()
returns table (category public.offer_category, "window" public.offer_window, shown bigint, accepted bigint)
language sql stable set search_path to '' as $$
  select o.category, i."window", count(*), count(*) filter (where i.accepted)
  from public.offer_impressions i
  join public.offers o on o.id = i.offer_id
  join public.properties p on p.id = i.property_id and not p.is_demo
  where i.channel <> 'web'
  group by 1, 2;
$$;
