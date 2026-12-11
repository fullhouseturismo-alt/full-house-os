-- Día 2: esquema analytics. Una sola definición por métrica (docs/METRICAS.md).
-- Las vistas corren con los permisos de quien consulta (security_invoker), así que cada
-- hotel ve solo lo suyo por las mismas reglas de las tablas. El rol copilot_ro llega el día 17.

create schema if not exists analytics;
grant usage on schema analytics to authenticated, service_role;

-- Noches de cada reserva vendida, con su parte del ingreso (prorrateo parejo por noche).
create view analytics.v_reservation_nights with (security_invoker = true) as
select
  r.org_id, r.property_id, r.id as reservation_id, r.unit_type_id, r.channel, r.currency,
  n::date as night,
  r.room_revenue_cents::numeric / r.nights as room_revenue_cents,
  r.extras_revenue_cents::numeric / r.nights as extras_revenue_cents
from public.reservations r
cross join generate_series(r.check_in, r.check_out - 1, interval '1 day') n
where r.status in ('confirmed', 'checked_in', 'checked_out');

-- KPI diarios por alojamiento: ocupación, ADR, RevPAR, TRevPAR, pauta y mezcla de canales.
-- Ventana: un año hacia atrás y uno hacia adelante.
create view analytics.v_kpi_daily with (security_invoker = true) as
with days as (
  select p.org_id, p.id as property_id, p.currency, d::date as date
  from public.properties p
  cross join generate_series(current_date - 365, current_date + 365, interval '1 day') d
),
capacity as (
  select property_id, count(*) filter (where active) as units from public.units group by property_id
),
out_of_service as (
  select b.property_id, n::date as date, count(*) as units
  from public.inventory_blocks b
  cross join generate_series(b.starts_on, b.ends_on - 1, interval '1 day') n
  where b.source = 'maintenance'
  group by 1, 2
),
sold as (
  select property_id, night as date, count(*) as nights,
    sum(room_revenue_cents) as room, sum(extras_revenue_cents) as extras
  from analytics.v_reservation_nights
  group by 1, 2
),
booked as (
  select r.property_id, (r.created_at at time zone 'America/Argentina/Buenos_Aires')::date as date,
    count(*) filter (where r.channel::text like 'direct_%') as direct_bookings,
    count(*) filter (where r.channel in ('booking', 'airbnb', 'expedia', 'despegar', 'agoda', 'hostelworld')) as ota_bookings,
    sum(r.total_cents * r.ota_commission_pct / 100)
      filter (where r.channel in ('booking', 'airbnb', 'expedia', 'despegar', 'agoda', 'hostelworld')) as commission,
    sum(r.total_cents * 0.15) filter (where r.channel::text like 'direct_%') as commission_avoided
  from public.reservations r
  where r.status in ('confirmed', 'checked_in', 'checked_out')
  group by 1, 2
),
spend as (
  select a.property_id, i.date, sum(i.spend_cents) as spend
  from public.ad_insights_daily i join public.ad_accounts a on a.id = i.ad_account_id
  where i.level = 'campaign'
  group by 1, 2
)
select
  d.org_id, d.property_id, d.date, d.currency,
  greatest(coalesce(c.units, 0) - coalesce(o.units, 0), 0)::int as units_available,
  coalesce(s.nights, 0)::int as units_sold,
  round(coalesce(s.room, 0))::bigint as room_revenue_cents,
  round(coalesce(s.extras, 0))::bigint as extras_revenue_cents,
  case when coalesce(s.nights, 0) > 0 then round(s.room / s.nights)::bigint end as adr_cents,
  case when coalesce(c.units, 0) - coalesce(o.units, 0) > 0
    then round(coalesce(s.nights, 0)::numeric / (c.units - coalesce(o.units, 0)), 4) end as occupancy,
  case when coalesce(c.units, 0) - coalesce(o.units, 0) > 0
    then round(coalesce(s.room, 0) / (c.units - coalesce(o.units, 0)))::bigint end as revpar_cents,
  case when coalesce(c.units, 0) - coalesce(o.units, 0) > 0
    then round((coalesce(s.room, 0) + coalesce(s.extras, 0)) / (c.units - coalesce(o.units, 0)))::bigint end as trevpar_cents,
  coalesce(sp.spend, 0)::bigint as ad_spend_cents,
  coalesce(b.direct_bookings, 0)::int as direct_bookings,
  coalesce(b.ota_bookings, 0)::int as ota_bookings,
  round(coalesce(b.commission, 0))::bigint as commission_cents,
  round(coalesce(b.commission_avoided, 0))::bigint as commission_avoided_cents,
  'verified'::public.confidence as occupancy_confidence,
  'hypothesis'::public.confidence as commission_confidence,
  'proxy'::public.confidence as commission_avoided_confidence
from days d
left join capacity c on c.property_id = d.property_id
left join out_of_service o on o.property_id = d.property_id and o.date = d.date
left join sold s on s.property_id = d.property_id and s.date = d.date
left join booked b on b.property_id = d.property_id and b.date = d.date
left join spend sp on sp.property_id = d.property_id and sp.date = d.date;

-- Economía por canal y mes de llegada: lo que de verdad deja cada canal.
create view analytics.v_channel_economics with (security_invoker = true) as
with fees as (
  select reservation_id, sum(fee_cents) as fee_cents
  from public.payments where status = 'approved' group by 1
)
select
  r.org_id, r.property_id, date_trunc('month', r.check_in)::date as month, r.channel, r.currency,
  count(*)::int as reservations,
  sum(r.nights)::int as nights,
  sum(r.total_cents)::bigint as total_cents,
  round(sum(r.total_cents * r.ota_commission_pct / 100))::bigint as commission_cents,
  coalesce(sum(f.fee_cents), 0)::bigint as payment_fee_cents,
  (sum(r.total_cents) - round(sum(r.total_cents * r.ota_commission_pct / 100)) - coalesce(sum(f.fee_cents), 0))::bigint
    as net_cents,
  case when r.channel::text like 'direct_%' or r.ota_commission_pct = 0 then 'verified' else 'hypothesis' end::public.confidence
    as commission_confidence
from public.reservations r
left join fees f on f.reservation_id = r.id
where r.status in ('confirmed', 'checked_in', 'checked_out')
group by 1, 2, 3, 4, 5, r.channel::text like 'direct_%' or r.ota_commission_pct = 0;

-- Embudo comercial por mes: consultas, calificados, cotizados, señados, perdidos.
create view analytics.v_funnel with (security_invoker = true) as
with conv as (
  select property_id, date_trunc('month', created_at)::date as month, count(*) as inquiries
  from public.conversations group by 1, 2
),
opp as (
  select org_id, property_id, date_trunc('month', created_at)::date as month,
    count(*) filter (where qualified_at is not null) as qualified,
    count(*) filter (where quoted_at is not null) as quoted,
    count(*) filter (where won_at is not null) as deposits,
    count(*) filter (where stage = 'lost') as lost,
    sum(estimated_value_cents) filter (where stage = 'lost' and quoted_at is not null) as money_on_table_cents
  from public.opportunities group by 1, 2, 3
)
select
  p.org_id, p.id as property_id, m.month,
  coalesce(c.inquiries, 0)::int as inquiries,
  coalesce(o.qualified, 0)::int as qualified,
  coalesce(o.quoted, 0)::int as quoted,
  coalesce(o.deposits, 0)::int as deposits,
  coalesce(o.lost, 0)::int as lost,
  case when coalesce(o.qualified, 0) > 0 then round(o.quoted::numeric / o.qualified, 4) end as quote_rate,
  case when coalesce(o.quoted, 0) > 0 then round(o.deposits::numeric / o.quoted, 4) end as deposit_rate,
  coalesce(o.money_on_table_cents, 0)::bigint as money_on_table_cents
from public.properties p
join (select property_id, month from conv union select property_id, month from opp) m on m.property_id = p.id
left join conv c on c.property_id = p.id and c.month = m.month
left join opp o on o.property_id = p.id and o.month = m.month;

-- Tiempo de primera respuesta por conversación (bot o persona).
create view analytics.v_response_times with (security_invoker = true) as
with first_in as (
  select conversation_id, min(sent_at) as at from public.messages where direction = 'in' group by 1
)
select
  c.org_id, c.property_id, c.id as conversation_id, c.channel,
  fi.at as first_inbound_at,
  fo.at as first_response_at,
  fo.sender_type as first_responder,
  extract(epoch from fo.at - fi.at)::int as seconds_to_first_response,
  extract(hour from fi.at at time zone 'America/Argentina/Buenos_Aires')::int as inbound_hour
from public.conversations c
join first_in fi on fi.conversation_id = c.id
left join lateral (
  select m.sent_at as at, m.sender_type from public.messages m
  where m.conversation_id = c.id and m.direction = 'out' and m.sent_at >= fi.at
  order by m.sent_at limit 1
) fo on true;

-- Pauta por anuncio y día, con los datos para la lectura de 4 partes dentro de cada conjunto.
create view analytics.v_ad_performance with (security_invoker = true) as
select
  i.org_id, a.property_id, i.platform, i.date,
  cmp.external_id as campaign_external_id, cmp.name as campaign_name,
  s.external_id as adset_external_id, s.name as adset_name,
  ad.external_id as ad_external_id, ad.name as ad_name,
  i.spend_cents, i.impressions, i.reach, i.frequency, i.outbound_clicks,
  i.video_3s_views, i.video_thruplays, i.conversations_started,
  case when i.impressions > 0 then round(i.spend_cents * 1000.0 / i.impressions)::bigint end as cpm_cents,
  case when i.impressions > 0 then round(i.outbound_clicks::numeric / i.impressions, 5) end as outbound_ctr,
  case when i.impressions > 0 and i.video_3s_views > 0 then round(i.video_3s_views::numeric / i.impressions, 4) end as hook_rate,
  case when i.video_3s_views > 0 then round(i.video_thruplays::numeric / i.video_3s_views, 4) end as hold_rate,
  case when i.conversations_started > 0 then round(i.spend_cents::numeric / i.conversations_started)::bigint end as cpl_cents,
  round(i.spend_cents::numeric / nullif(sum(i.spend_cents) over (partition by s.id, i.date), 0), 4) as adset_spend_share
from public.ad_insights_daily i
join public.ad_accounts a on a.id = i.ad_account_id
join public.ads ad on ad.external_id = i.external_id and ad.org_id = i.org_id
join public.ad_sets s on s.id = ad.ad_set_id
join public.ad_campaigns cmp on cmp.id = s.campaign_id
where i.level = 'ad';

-- Resultado de las ofertas: muestras, aceptadas, ingreso y margen.
create view analytics.v_offers_performance with (security_invoker = true) as
select
  o.org_id, o.property_id, o.id as offer_id, o.name, o.category,
  count(i.id)::int as impressions,
  count(i.id) filter (where i.accepted)::int as accepted,
  case when count(i.id) > 0 then round(count(i.id) filter (where i.accepted)::numeric / count(i.id), 4) end as acceptance_rate,
  coalesce(sum(i.revenue_cents), 0)::bigint as revenue_cents,
  (coalesce(sum(i.revenue_cents), 0) - o.cost_cents * count(i.id) filter (where i.accepted))::bigint as margin_cents
from public.offers o
left join public.offer_impressions i on i.offer_id = o.id
group by o.id;

-- Satisfacción por aspecto y mes.
create view analytics.v_satisfaction_by_aspect with (security_invoker = true) as
select
  org_id, property_id, aspect, date_trunc('month', created_at)::date as month,
  count(*)::int as mentions,
  round(avg(sentiment), 2) as avg_sentiment,
  count(*) filter (where sentiment < 0)::int as negatives,
  count(*) filter (where severity = 'high')::int as high_severity
from public.feedback_items
group by 1, 2, 3, 4;

-- Caja proyectada: señas cobradas de estadías futuras y saldos a cobrar por ventana.
create view analytics.v_cash_projection with (security_invoker = true) as
select
  org_id, property_id, currency,
  sum(paid_cents) filter (where check_in > current_date)::bigint as deposits_held_cents,
  sum(balance_cents) filter (where check_in between current_date and current_date + 30)::bigint as due_30d_cents,
  sum(balance_cents) filter (where check_in between current_date and current_date + 60)::bigint as due_60d_cents,
  sum(balance_cents) filter (where check_in between current_date and current_date + 90)::bigint as due_90d_cents
from public.reservations
where status in ('tentative', 'confirmed')
group by 1, 2, 3;

-- Pace: noches en cartera para cada fecha futura contra lo que había a la misma anticipación un año antes.
create view analytics.v_pace with (security_invoker = true) as
with future as (
  select p.org_id, p.id as property_id, d::date as date
  from public.properties p
  cross join generate_series(current_date, current_date + 180, interval '1 day') d
)
select
  f.org_id, f.property_id, f.date,
  (select count(*) from analytics.v_reservation_nights n
    where n.property_id = f.property_id and n.night = f.date)::int as nights_on_books,
  (select count(*) from public.reservations r
    where r.property_id = f.property_id
      and r.status in ('confirmed', 'checked_in', 'checked_out')
      and (f.date - 364) >= r.check_in and (f.date - 364) < r.check_out
      and r.created_at <= now() - interval '364 days')::int as nights_same_lead_last_year,
  case when exists (
    select 1 from public.reservations r where r.property_id = f.property_id and r.check_in <= current_date - 364
  ) then 'verified' else 'hypothesis' end::public.confidence as confidence
from future f;

-- Presión de contacto por huésped: contactos de 7 y 30 días ponderados por canal, menos respuestas.
create view analytics.v_contact_pressure with (security_invoker = true) as
select
  l.org_id, l.guest_id,
  count(*) filter (where l.created_at > now() - interval '7 days')::int as contacts_7d,
  count(*) filter (where l.created_at > now() - interval '30 days')::int as contacts_30d,
  round(sum(
    case l.channel
      when 'whatsapp_template_marketing' then 3
      when 'whatsapp_invite' then 2
      when 'whatsapp_session' then 1.5
      when 'email' then 1
      when 'retargeting' then 0.5
      else 1
    end * case when l.created_at > now() - interval '7 days' then 2 else 1 end
  ) - 2 * count(*) filter (where l.outcome in ('replied', 'booked')), 2) as pressure,
  max(l.send_at) as last_contact_at
from public.contact_log l
where l.decision = 'sent' and l.created_at > now() - interval '30 days'
group by 1, 2;

-- Resultado de cada campaña de email (únicos por huésped).
create view analytics.v_campaign_results with (security_invoker = true) as
select
  c.org_id, c.property_id, c.id as campaign_id, c.name, c.sent_at,
  count(distinct e.guest_id) filter (where e.kind = 'sent')::int as sent,
  count(distinct e.guest_id) filter (where e.kind = 'delivered')::int as delivered,
  count(distinct e.guest_id) filter (where e.kind = 'opened')::int as opened,
  count(distinct e.guest_id) filter (where e.kind = 'clicked')::int as clicked,
  count(distinct e.guest_id) filter (where e.kind = 'bounced')::int as bounced,
  count(distinct e.guest_id) filter (where e.kind = 'unsubscribed')::int as unsubscribed,
  round(count(distinct e.guest_id) filter (where e.kind = 'opened')::numeric
    / nullif(count(distinct e.guest_id) filter (where e.kind = 'delivered'), 0), 4) as open_rate,
  round(count(distinct e.guest_id) filter (where e.kind = 'clicked')::numeric
    / nullif(count(distinct e.guest_id) filter (where e.kind = 'delivered'), 0), 4) as click_rate
from public.email_campaigns c
left join public.email_events e on e.campaign_id = c.id
group by c.id;

-- Fechas flojas de los próximos 60 días (ocupación menor al 50%).
create view analytics.v_occupancy_gaps with (security_invoker = true) as
select org_id, property_id, date, units_available, units_sold, occupancy
from analytics.v_kpi_daily
where date between current_date and current_date + 60
  and units_available > 0
  and coalesce(occupancy, 0) < 0.5;

-- Salud de la sincronización con canales.
create view analytics.v_channel_sync_health with (security_invoker = true) as
select
  c.org_id, c.property_id, c.id as connection_id, c.provider, c.status, c.last_push_at, c.last_pull_at, c.last_error,
  (select l.status from public.ari_sync_log l where l.connection_id = c.id order by l.at desc limit 1) as last_sync_status,
  (select count(*) from public.ari_sync_log l
    where l.connection_id = c.id and l.status = 'failed' and l.at > now() - interval '24 hours')::int as failures_24h
from public.channel_connections c;

grant select on all tables in schema analytics to authenticated, service_role;
