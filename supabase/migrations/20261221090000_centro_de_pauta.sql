-- Día 12: centro de pauta. Una atribución por consulta, alcance real por período, resultados por
-- anuncio según docs/METRICAS.md y públicos de retargeting.

-- ---------------------------------------------------------------- cuentas
alter table public.ad_accounts
  add column last_synced_at timestamptz,
  add column last_error text;

-- ---------------------------------------------------------------- atribución
-- Una sola por consulta (o por reserva, si entró sin consulta). Si hay repetidas queda la mejor.
delete from public.attributions a using public.attributions b
where a.id <> b.id
  and ((a.opportunity_id is not null and a.opportunity_id = b.opportunity_id)
    or (a.opportunity_id is null and b.opportunity_id is null and a.reservation_id = b.reservation_id))
  and (array_position(array['ctwa', 'last_paid_click', 'first_touch', 'self_reported'], b.model), b.created_at, b.id)
    < (array_position(array['ctwa', 'last_paid_click', 'first_touch', 'self_reported'], a.model), a.created_at, a.id);
create unique index attributions_one_per_opportunity on public.attributions (opportunity_id)
  where opportunity_id is not null;
create unique index attributions_one_per_reservation on public.attributions (reservation_id)
  where opportunity_id is null;
create index attributions_property_ad_idx on public.attributions (property_id, ad_platform, ad_id);

-- ---------------------------------------------------------------- alcance del período
-- El alcance no se suma entre días: la misma persona ve el anuncio varias veces. La plataforma lo
-- informa para el período entero y de ahí sale la frecuencia real.
create table public.ad_reach_periods (
  org_id uuid not null references public.organizations (id) on delete cascade,
  ad_account_id uuid not null references public.ad_accounts (id) on delete cascade,
  platform public.ad_platform not null,
  level text not null check (level in ('ad', 'adset', 'campaign')),
  external_id text not null,
  days int not null check (days in (7, 30, 90)),
  until date not null,
  impressions bigint not null default 0,
  reach bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (platform, level, external_id, days)
);
create index ad_reach_periods_account_idx on public.ad_reach_periods (ad_account_id, days);
create index ad_reach_periods_org_idx on public.ad_reach_periods (org_id);
select private.org_table('ad_reach_periods', 'marketing');

-- ---------------------------------------------------------------- consultas con su resultado
-- Una fila por consulta atribuida, ubicada en el día en que llegó. La seña cuenta si hay un pago
-- acreditado en una reserva directa que sigue en pie. La plata es el total de la reserva.
create view analytics.v_ad_leads with (security_invoker = true) as
select
  a.id, a.org_id, a.property_id, a.ad_platform as platform, a.model,
  a.campaign_id, a.adset_id, a.ad_id,
  (coalesce(o.created_at, own.created_at) at time zone p.timezone)::date as day,
  (o.qualified_at is not null or coalesce(r.paid, false)) as qualified,
  coalesce(r.paid, false) as deposit,
  (r.first_paid_at at time zone p.timezone)::date as deposit_day,
  coalesce(r.ars_cents, 0)::bigint as revenue_ars_cents,
  coalesce(r.usd_cents, 0)::bigint as revenue_usd_cents,
  a.confidence as origin_confidence,
  -- Un pago de prueba no prueba nada: baja a hipótesis (la etiqueta más baja manda).
  case when coalesce(r.paid, false) and not r.real_payment then 'hypothesis'::public.confidence
       else a.confidence end as deposit_confidence
from public.attributions a
join public.properties p on p.id = a.property_id
left join public.opportunities o on o.id = a.opportunity_id
left join public.reservations own on own.id = a.reservation_id
left join lateral (
  select true as paid, bool_and(x.real_payment) as real_payment, min(x.paid_at) as first_paid_at,
    sum(x.total_cents) filter (where x.currency = 'ARS') as ars_cents,
    sum(x.total_cents) filter (where x.currency = 'USD') as usd_cents
  from (
    select res.id, res.total_cents, res.currency, min(coalesce(pay.paid_at, pay.created_at)) as paid_at,
      bool_or(coalesce(pay.provider_payment_id, '') not like 'mock-%') as real_payment
    from public.reservations res
    join public.payments pay on pay.reservation_id = res.id
      and pay.status = 'approved' and pay.amount_cents > 0
    where (res.opportunity_id = a.opportunity_id or res.id = a.reservation_id)
      and res.status in ('confirmed', 'checked_in', 'checked_out')
      and res.channel::text like 'direct%'
    group by res.id
  ) x
  having count(*) > 0
) r on true
where a.ad_platform is not null;
grant select on analytics.v_ad_leads to authenticated, service_role;

-- Por anuncio y por día: suma los resultados propios a lo que informa la plataforma.
create or replace view analytics.v_ad_performance with (security_invoker = true) as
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
  round(i.spend_cents::numeric / nullif(sum(i.spend_cents) over (partition by s.id, i.date), 0), 4) as adset_spend_share,
  coalesce(l.qualified, 0)::int as qualified,
  coalesce(l.deposits, 0)::int as deposits,
  case when l.qualified > 0 then round(i.spend_cents::numeric / l.qualified)::bigint end as cpql_cents,
  case when l.deposits > 0 then round(i.spend_cents::numeric / l.deposits)::bigint end as cost_per_deposit_cents,
  coalesce(l.revenue_cents, 0)::bigint as revenue_cents,
  coalesce(l.verified_revenue_cents, 0)::bigint as verified_revenue_cents,
  case when i.spend_cents > 0 then round(coalesce(l.revenue_cents, 0)::numeric / i.spend_cents, 4) end as real_roas,
  case when i.spend_cents > 0 then round(coalesce(l.verified_revenue_cents, 0)::numeric / i.spend_cents, 4) end as verified_roas
from public.ad_insights_daily i
join public.ad_accounts a on a.id = i.ad_account_id
join public.ad_campaigns cmp on cmp.ad_account_id = a.id
join public.ad_sets s on s.campaign_id = cmp.id
join public.ads ad on ad.ad_set_id = s.id and ad.external_id = i.external_id
left join lateral (
  -- Solo la plata en la moneda de la cuenta: pesos y dólares no se mezclan.
  select count(*) filter (where v.qualified) as qualified, count(*) filter (where v.deposit) as deposits,
    sum(case a.currency when 'USD' then v.revenue_usd_cents else v.revenue_ars_cents end) as revenue_cents,
    sum(case a.currency when 'USD' then v.revenue_usd_cents else v.revenue_ars_cents end)
      filter (where v.deposit_confidence = 'verified') as verified_revenue_cents
  from analytics.v_ad_leads v
  where v.property_id = a.property_id and v.platform = i.platform and v.ad_id = i.external_id and v.day = i.date
) l on true
where i.level = 'ad';

-- ---------------------------------------------------------------- lectura del panel
create or replace function public.ad_leads(p_property_id uuid, p_from date, p_to date)
returns setof analytics.v_ad_leads language sql stable set search_path = '' as $$
  select * from analytics.v_ad_leads
  where property_id = p_property_id and day between p_from and p_to
  order by id
$$;

create or replace function public.ad_spend(p_account_id uuid, p_from date, p_to date)
returns table (
  level text, external_id text, days bigint, spend_cents bigint, impressions bigint, reach bigint,
  clicks bigint, outbound_clicks bigint, video_3s_views bigint, video_thruplays bigint,
  conversations_started bigint, platform_conversions bigint, platform_conversion_value_cents bigint
) language sql stable set search_path = '' as $$
  select i.level, i.external_id, count(*), sum(i.spend_cents)::bigint, sum(i.impressions)::bigint,
    sum(i.reach)::bigint, sum(i.clicks)::bigint, sum(i.outbound_clicks)::bigint,
    sum(i.video_3s_views)::bigint, sum(i.video_thruplays)::bigint,
    sum(i.conversations_started)::bigint, sum(i.platform_conversions)::bigint,
    sum(i.platform_conversion_value_cents)::bigint
  from public.ad_insights_daily i
  where i.ad_account_id = p_account_id and i.date between p_from and p_to
  group by i.level, i.external_id
  order by i.level, i.external_id
$$;
revoke execute on function public.ad_leads(uuid, date, date), public.ad_spend(uuid, date, date) from public, anon;
grant execute on function public.ad_leads(uuid, date, date), public.ad_spend(uuid, date, date) to authenticated, service_role;

-- ---------------------------------------------------------------- públicos de retargeting
-- Los pide el motor de contacto (día 14). Acá no hay emails ni teléfonos: se leen y cifran al subir.
create table public.retargeting_audiences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  name text not null,
  external_id text,
  fingerprint text,
  size int not null default 0,
  simulated boolean not null default false,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (property_id, name)
);
create index retargeting_audiences_org_idx on public.retargeting_audiences (org_id);
select private.org_table('retargeting_audiences', 'marketing');

create table public.retargeting_members (
  audience_id uuid not null references public.retargeting_audiences (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  until timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (audience_id, guest_id)
);
create index retargeting_members_guest_idx on public.retargeting_members (guest_id);
create index retargeting_members_org_idx on public.retargeting_members (org_id);
select private.org_table('retargeting_members', 'marketing');

-- Quiénes pueden estar hoy en un público: su última decisión sobre anuncios personalizados es "sí",
-- no pidieron ninguna baja y el pedido sigue vigente.
create or replace function public.audience_guests(p_audience_id uuid)
returns table (guest_id uuid, email text, phone_e164 text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.email::text, g.phone_e164
  from public.retargeting_members m
  join public.guests g on g.id = m.guest_id and g.org_id = m.org_id
  where m.audience_id = p_audience_id and m.until > now()
    and (select c.granted from public.consents c
         where c.guest_id = g.id and c.kind = 'retargeting'
         order by c.at desc, c.created_at desc limit 1)
    and not exists (select 1 from public.suppressions s where s.guest_id = g.id and s.reason <> 'bounce')
  order by g.id
$$;
revoke execute on function public.audience_guests(uuid) from public, anon, authenticated;
grant execute on function public.audience_guests(uuid) to service_role;
