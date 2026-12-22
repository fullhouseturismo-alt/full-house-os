-- Las vistas v_* corren con los permisos de quien consulta, también cuando otra vista las usa por dentro.
-- El rol del copiloto no tiene permiso sobre las tablas, así que las lee a través de una función por
-- vista, que corre como el dueño y devuelve solo el alojamiento fijado.
do $$
declare t text;
begin
  foreach t in array array['months', 'kpi_daily', 'channel_economics', 'reservation_economics', 'extras_by_segment', 'costs_monthly', 'cash_projection', 'pace', 'funnel', 'response_times', 'assistant_deposits', 'ad_performance', 'ad_leads', 'offers_performance', 'campaign_results'] loop
    execute format('create function analytics.asked_%s() returns setof analytics.v_%s language sql stable security definer set search_path to '''' as %L',
      t, t, format('select * from analytics.v_%s where property_id = analytics.asked_property()', t));
    execute format('revoke all on function analytics.asked_%s() from public', t);
    execute format('grant execute on function analytics.asked_%s() to copilot_ro', t);
  end loop;
end $$;

create or replace view analytics.ask_months with (security_barrier = true) as
select month, currency, nights_available, nights_sold, occupancy, adr_cents / 100.0 as adr, revpar_cents / 100.0 as revpar,
  trevpar_cents / 100.0 as trevpar, room_revenue_cents / 100.0 as room_revenue, extras_revenue_cents / 100.0 as extras_revenue,
  ad_spend_cents / 100.0 as ad_spend, fixed_cents / 100.0 as fixed_costs, variable_cents / 100.0 as variable_costs,
  margin_per_night_cents / 100.0 as margin_per_night, break_even_occupancy, break_even_confidence
from analytics.asked_months();

create or replace view analytics.ask_days with (security_barrier = true) as
select date, currency, units_available, units_sold, occupancy, adr_cents / 100.0 as adr, revpar_cents / 100.0 as revpar,
  trevpar_cents / 100.0 as trevpar, room_revenue_cents / 100.0 as room_revenue, extras_revenue_cents / 100.0 as extras_revenue,
  direct_bookings as direct_bookings_made, ota_bookings as ota_bookings_made
from analytics.asked_kpi_daily();

create or replace view analytics.ask_channels with (security_barrier = true) as
select month as arrival_month, channel::text as channel, currency, reservations, nights, total_cents / 100.0 as gross,
  commission_cents / 100.0 as commission, payment_fee_cents / 100.0 as payment_cost, net_cents / 100.0 as net,
  commission_confidence::text as confidence
from analytics.asked_channel_economics();

create or replace view analytics.ask_reservations with (security_barrier = true) as
select e.check_in as arrival, e.check_out as departure, e.nights, e.booked_on, e.channel::text as channel,
  case when e.is_direct then 'direct' when e.is_ota then 'ota' else 'other' end as sale_type, e.segment,
  t.name as unit_type, e.adults, e.children, e.status::text as status, e.currency,
  e.room_revenue_cents / 100.0 as room_revenue, e.extras_revenue_cents / 100.0 as extras_revenue,
  e.total_cents / 100.0 as total, e.commission_cents / 100.0 as commission,
  e.commission_avoided_cents / 100.0 as commission_avoided, e.net_cents / 100.0 as net, g.city as guest_city, g.country as guest_country
from analytics.asked_reservation_economics() e
join public.reservations r on r.id = e.reservation_id
left join public.unit_types t on t.id = e.unit_type_id
left join public.guests g on g.id = r.guest_id;

create or replace view analytics.ask_extras_by_segment with (security_barrier = true) as
select month as arrival_month, segment, currency, stays, stays_with_extras, nights, extras_cents / 100.0 as extras,
  room_cents / 100.0 as room_revenue
from analytics.asked_extras_by_segment();

create or replace view analytics.ask_costs with (security_barrier = true) as
select month, category, name, kind, currency, amount_cents / 100.0 as amount, estimated
from analytics.asked_costs_monthly();

create or replace view analytics.ask_cash with (security_barrier = true) as
select currency, deposits_held_cents / 100.0 as deposits_held, due_30d_cents / 100.0 as due_30d, due_60d_cents / 100.0 as due_60d,
  due_90d_cents / 100.0 as due_90d, deposits_30d_cents / 100.0 as deposits_30d, deposits_60d_cents / 100.0 as deposits_60d,
  deposits_90d_cents / 100.0 as deposits_90d
from analytics.asked_cash_projection();

create or replace view analytics.ask_pace with (security_barrier = true) as
select date, nights_on_books, nights_same_lead_last_year, confidence::text as confidence
from analytics.asked_pace();

create or replace view analytics.ask_funnel with (security_barrier = true) as
select month, inquiries, qualified, quoted, deposits, lost, quote_rate, deposit_rate, money_on_table_cents / 100.0 as money_on_table
from analytics.asked_funnel();

create or replace view analytics.ask_response_times with (security_barrier = true) as
select r.first_inbound_at::date as day, r.channel::text as channel, r.inbound_hour, r.first_responder::text as responder,
  r.seconds_to_first_response as seconds
from analytics.asked_response_times() r;

create or replace view analytics.ask_assistant_deposits with (security_barrier = true) as
select paid_on, currency, deposit_cents / 100.0 as deposit, total_cents / 100.0 as reservation_total, confidence::text as confidence
from analytics.asked_assistant_deposits();

create or replace view analytics.ask_ads with (security_barrier = true) as
select v.date, v.platform::text as platform, v.campaign_external_id as campaign_id, v.campaign_name, v.adset_name, v.ad_name,
  v.spend_cents / 100.0 as spend, v.impressions, v.outbound_clicks, v.conversations_started
from analytics.asked_ad_performance() v;

create or replace view analytics.ask_ad_leads with (security_barrier = true) as
select l.day, l.platform::text as platform, l.campaign_id, l.qualified, l.deposit, l.revenue_ars_cents / 100.0 as revenue_ars,
  l.revenue_usd_cents / 100.0 as revenue_usd, l.origin_confidence::text as origin_confidence, l.deposit_confidence::text as deposit_confidence
from analytics.asked_ad_leads() l;

create or replace view analytics.ask_offers with (security_barrier = true) as
select name, category::text as category, impressions as shown, accepted, acceptance_rate, revenue_cents / 100.0 as revenue,
  margin_cents / 100.0 as margin
from analytics.asked_offers_performance();

create or replace view analytics.ask_emails with (security_barrier = true) as
select name, sent_at::date as sent_on, sent, delivered, opened, clicked, unsubscribed, open_rate, click_rate
from analytics.asked_campaign_results();
