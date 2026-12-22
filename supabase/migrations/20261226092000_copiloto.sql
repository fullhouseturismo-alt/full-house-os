-- Día 17: copiloto de solo lectura. El rol copilot_ro no tiene contraseña ni puede conectarse: solo
-- presta sus permisos a public.copilot_query(), que corre la consulta como él. Ve nada más que las
-- vistas analytics.ask_*, y cada una muestra solo el alojamiento fijado para esa consulta.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'copilot_ro') then
    create role copilot_ro nologin noinherit;
  end if;
end $$;
grant copilot_ro to postgres;

-- Alojamiento de la consulta en curso. Sin fijar, no hay filas.
create function analytics.asked_property() returns uuid
language sql stable set search_path to '' as $$
  select nullif(current_setting('app.property_id', true), '')::uuid
$$;

-- Las vistas ask_* corren con los permisos de su dueño (no security_invoker): por eso filtran siempre
-- por asked_property() y no se le dan a los usuarios del panel. Los montos van en pesos o dólares, no en
-- centavos. Sin nombres, teléfonos ni emails de huéspedes.
create view analytics.ask_months with (security_barrier = true) as
select month, currency, nights_available, nights_sold, occupancy, adr_cents / 100.0 as adr, revpar_cents / 100.0 as revpar,
  trevpar_cents / 100.0 as trevpar, room_revenue_cents / 100.0 as room_revenue, extras_revenue_cents / 100.0 as extras_revenue,
  ad_spend_cents / 100.0 as ad_spend, fixed_cents / 100.0 as fixed_costs, variable_cents / 100.0 as variable_costs,
  margin_per_night_cents / 100.0 as margin_per_night, break_even_occupancy, break_even_confidence
from analytics.v_months where property_id = (select analytics.asked_property());

create view analytics.ask_days with (security_barrier = true) as
select date, currency, units_available, units_sold, occupancy, adr_cents / 100.0 as adr, revpar_cents / 100.0 as revpar,
  trevpar_cents / 100.0 as trevpar, room_revenue_cents / 100.0 as room_revenue, extras_revenue_cents / 100.0 as extras_revenue,
  direct_bookings as direct_bookings_made, ota_bookings as ota_bookings_made
from analytics.v_kpi_daily where property_id = (select analytics.asked_property());

create view analytics.ask_channels with (security_barrier = true) as
select month as arrival_month, channel::text as channel, currency, reservations, nights, total_cents / 100.0 as gross,
  commission_cents / 100.0 as commission, payment_fee_cents / 100.0 as payment_cost, net_cents / 100.0 as net,
  commission_confidence::text as confidence
from analytics.v_channel_economics where property_id = (select analytics.asked_property());

create view analytics.ask_reservations with (security_barrier = true) as
select e.check_in as arrival, e.check_out as departure, e.nights, e.booked_on, e.channel::text as channel,
  case when e.is_direct then 'direct' when e.is_ota then 'ota' else 'other' end as sale_type, e.segment,
  t.name as unit_type, e.adults, e.children, e.status::text as status, e.currency,
  e.room_revenue_cents / 100.0 as room_revenue, e.extras_revenue_cents / 100.0 as extras_revenue,
  e.total_cents / 100.0 as total, e.commission_cents / 100.0 as commission,
  e.commission_avoided_cents / 100.0 as commission_avoided, e.net_cents / 100.0 as net, g.city as guest_city, g.country as guest_country
from analytics.v_reservation_economics e
join public.reservations r on r.id = e.reservation_id
left join public.unit_types t on t.id = e.unit_type_id
left join public.guests g on g.id = r.guest_id
where e.property_id = (select analytics.asked_property());

create view analytics.ask_cancellations with (security_barrier = true) as
select r.check_in as arrival, (r.cancelled_at at time zone p.timezone)::date as cancelled_on, r.channel::text as channel,
  r.status::text as status, r.nights, r.currency, r.cancel_reason
from public.reservations r join public.properties p on p.id = r.property_id
where r.status in ('cancelled', 'no_show') and r.property_id = (select analytics.asked_property());

create view analytics.ask_extras_by_segment with (security_barrier = true) as
select month as arrival_month, segment, currency, stays, stays_with_extras, nights, extras_cents / 100.0 as extras,
  room_cents / 100.0 as room_revenue
from analytics.v_extras_by_segment where property_id = (select analytics.asked_property());

create view analytics.ask_costs with (security_barrier = true) as
select month, category, name, kind, currency, amount_cents / 100.0 as amount, estimated
from analytics.v_costs_monthly where property_id = (select analytics.asked_property());

create view analytics.ask_cash with (security_barrier = true) as
select currency, deposits_held_cents / 100.0 as deposits_held, due_30d_cents / 100.0 as due_30d, due_60d_cents / 100.0 as due_60d,
  due_90d_cents / 100.0 as due_90d, deposits_30d_cents / 100.0 as deposits_30d, deposits_60d_cents / 100.0 as deposits_60d,
  deposits_90d_cents / 100.0 as deposits_90d
from analytics.v_cash_projection where property_id = (select analytics.asked_property());

create view analytics.ask_pace with (security_barrier = true) as
select date, nights_on_books, nights_same_lead_last_year, confidence::text as confidence
from analytics.v_pace where property_id = (select analytics.asked_property());

create view analytics.ask_funnel with (security_barrier = true) as
select month, inquiries, qualified, quoted, deposits, lost, quote_rate, deposit_rate, money_on_table_cents / 100.0 as money_on_table
from analytics.v_funnel where property_id = (select analytics.asked_property());

create view analytics.ask_response_times with (security_barrier = true) as
select r.first_inbound_at::date as day, r.channel::text as channel, r.inbound_hour, r.first_responder::text as responder,
  r.seconds_to_first_response as seconds
from analytics.v_response_times r where r.property_id = (select analytics.asked_property());

create view analytics.ask_assistant_deposits with (security_barrier = true) as
select paid_on, currency, deposit_cents / 100.0 as deposit, total_cents / 100.0 as reservation_total, confidence::text as confidence
from analytics.v_assistant_deposits where property_id = (select analytics.asked_property());

create view analytics.ask_ads with (security_barrier = true) as
select v.date, v.platform::text as platform, v.campaign_external_id as campaign_id, v.campaign_name, v.adset_name, v.ad_name,
  v.spend_cents / 100.0 as spend, v.impressions, v.outbound_clicks, v.conversations_started
from analytics.v_ad_performance v where v.property_id = (select analytics.asked_property());

create view analytics.ask_ad_leads with (security_barrier = true) as
select l.day, l.platform::text as platform, l.campaign_id, l.qualified, l.deposit, l.revenue_ars_cents / 100.0 as revenue_ars,
  l.revenue_usd_cents / 100.0 as revenue_usd, l.origin_confidence::text as origin_confidence, l.deposit_confidence::text as deposit_confidence
from analytics.v_ad_leads l where l.property_id = (select analytics.asked_property());

create view analytics.ask_offers with (security_barrier = true) as
select name, category::text as category, impressions as shown, accepted, acceptance_rate, revenue_cents / 100.0 as revenue,
  margin_cents / 100.0 as margin
from analytics.v_offers_performance where property_id = (select analytics.asked_property());

create view analytics.ask_satisfaction with (security_barrier = true) as
select date_trunc('month', i.created_at)::date as month, i.aspect, i.segment, count(*)::int as mentions,
  round(avg(i.sentiment), 2) as avg_sentiment, count(*) filter (where i.sentiment > 0)::int as positives,
  count(*) filter (where i.sentiment < 0)::int as negatives
from public.feedback_items i where i.property_id = (select analytics.asked_property()) group by 1, 2, 3;

create view analytics.ask_surveys with (security_barrier = true) as
select r.created_at::date as day, r.score as pulse_1_to_5, r.nps as nps_0_to_10
from public.survey_responses r where r.property_id = (select analytics.asked_property());

create view analytics.ask_reviews with (security_barrier = true) as
select r.published_at::date as day, r.platform, r.rating
from public.reviews r where r.property_id = (select analytics.asked_property());

create view analytics.ask_emails with (security_barrier = true) as
select name, sent_at::date as sent_on, sent, delivered, opened, clicked, unsubscribed, open_rate, click_rate
from analytics.v_campaign_results where property_id = (select analytics.asked_property());

create view analytics.ask_personas with (security_barrier = true) as
select name, description, size, avg_value_cents / 100.0 as avg_value
from public.personas where property_id = (select analytics.asked_property());

do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'analytics' and c.relname like 'ask\_%' loop
    execute format('revoke all on analytics.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on analytics.%I to copilot_ro', t);
  end loop;
end $$;
grant usage on schema analytics to copilot_ro;
revoke all on function analytics.asked_property() from public;
grant execute on function analytics.asked_property() to copilot_ro;

-- Corre una consulta del copiloto. La app ya la revisó (una sola, solo vistas ask_*, solo funciones
-- permitidas); acá se vuelve a cortar lo que permitiría cambiar de alojamiento o salir de las vistas.
-- Es "stable": Postgres no deja escribir nada desde adentro.
create function public.copilot_query(p_property_id uuid, p_sql text)
returns json language plpgsql stable security definer
set search_path to '' set statement_timeout to '5s' as $$
declare v json;
begin
  if p_property_id is null or p_sql !~* '^\s*(select|with)\M' or length(p_sql) > 6000
    or p_sql ~* '(;|--|/\*|\$|\\|u&|_to_xml|\mset_config\M|\mcurrent_setting\M|\masked_property\M|\mpg_|\mlo_|dblink|information_schema|\m(public|private|auth|vault|storage|extensions)\s*\.|\manalytics\s*\.\s*"?v_)' then
    raise exception 'consulta_no_permitida' using errcode = '42501';
  end if;
  perform set_config('app.property_id', p_property_id::text, true);
  execute 'select coalesce(json_agg(q), ''[]'') from (select * from (' || p_sql || ') s limit 501) q' into v;
  if current_setting('app.property_id', true) is distinct from p_property_id::text then
    raise exception 'consulta_no_permitida' using errcode = '42501';
  end if;
  perform set_config('app.property_id', '', true);
  return v;
end;
$$;
-- El dueño de la función es el rol de solo lectura: con sus permisos corre la consulta.
grant create on schema public to copilot_ro;
alter function public.copilot_query(uuid, text) owner to copilot_ro;
revoke create on schema public from copilot_ro;
set role copilot_ro;
revoke all on function public.copilot_query(uuid, text) from public, anon, authenticated;
grant execute on function public.copilot_query(uuid, text) to service_role;
reset role;
