-- Resultados de campañas: las reservas por email se calculaban una vez por cada envío (y sobre todos los
-- hoteles), y con más campañas se pasaba del tiempo máximo (57014). Ahora se calculan una sola vez por
-- alojamiento y se suman por campaña. Mismo resultado.
create or replace function public.email_campaign_stats(p_property_id uuid)
returns table (
  campaign_id uuid, recipients int, pending int, sent int, simulated int, rejected int, failed int,
  delivered int, opened int, clicked int, bounced int, complained int, unsubscribed int,
  bookings int, revenue_ars_cents bigint, revenue_usd_cents bigint, verified_bookings int, real_bookings int
) language sql stable set search_path = '' as $$
  with s as (
    select s.campaign_id, count(*)::int as recipients,
      (count(*) filter (where s.status in ('queued', 'sending')))::int as pending,
      (count(*) filter (where s.status = 'sent'))::int as sent,
      (count(*) filter (where s.status = 'simulated'))::int as simulated,
      (count(*) filter (where s.status in ('rejected', 'cancelled')))::int as rejected,
      (count(*) filter (where s.status = 'failed'))::int as failed,
      count(s.delivered_at)::int as delivered, count(s.opened_at)::int as opened,
      count(s.clicked_at)::int as clicked, count(s.bounced_at)::int as bounced,
      count(s.complained_at)::int as complained, count(s.unsubscribed_at)::int as unsubscribed
    from public.email_sends s
    where s.property_id = p_property_id
    group by s.campaign_id
  ), b as materialized (
    select v.campaign_id, count(*) as n,
      sum(v.total_cents) filter (where v.currency = 'ARS') as ars,
      sum(v.total_cents) filter (where v.currency = 'USD') as usd,
      count(*) filter (where v.confidence = 'verified') as verified,
      count(*) filter (where v.confidence <> 'hypothesis') as paid_for_real
    from analytics.v_email_bookings v
    where v.property_id = p_property_id
    group by v.campaign_id
  )
  select c.id, coalesce(s.recipients, 0), coalesce(s.pending, 0), coalesce(s.sent, 0),
    coalesce(s.simulated, 0), coalesce(s.rejected, 0), coalesce(s.failed, 0),
    coalesce(s.delivered, 0), coalesce(s.opened, 0), coalesce(s.clicked, 0), coalesce(s.bounced, 0),
    coalesce(s.complained, 0), coalesce(s.unsubscribed, 0),
    coalesce(b.n, 0)::int, coalesce(b.ars, 0)::bigint, coalesce(b.usd, 0)::bigint,
    coalesce(b.verified, 0)::int, coalesce(b.paid_for_real, 0)::int
  from public.email_campaigns c
  left join s on s.campaign_id = c.id
  left join b on b.campaign_id = c.id
  where c.property_id = p_property_id
  order by c.id
$$;
