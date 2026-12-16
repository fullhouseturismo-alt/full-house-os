-- ad_leads con sus columnas declaradas, para que la app las lea con tipos.
drop function public.ad_leads(uuid, date, date);
create function public.ad_leads(p_property_id uuid, p_from date, p_to date)
returns table (
  id uuid, platform public.ad_platform, campaign_id text, adset_id text, ad_id text, day date,
  qualified boolean, deposit boolean, deposit_day date, revenue_ars_cents bigint, revenue_usd_cents bigint,
  origin_confidence public.confidence, deposit_confidence public.confidence
) language sql stable set search_path = '' as $$
  select v.id, v.platform, v.campaign_id, v.adset_id, v.ad_id, v.day, v.qualified, v.deposit, v.deposit_day,
    v.revenue_ars_cents, v.revenue_usd_cents, v.origin_confidence, v.deposit_confidence
  from analytics.v_ad_leads v
  where v.property_id = p_property_id and v.day between p_from and p_to
  order by v.id
$$;
revoke execute on function public.ad_leads(uuid, date, date) from public, anon;
grant execute on function public.ad_leads(uuid, date, date) to authenticated, service_role;
