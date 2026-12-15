-- Motor de reservas web: la reserva que arranca el huésped es una cotización más (mismas tablas,
-- mismas políticas de seguridad) con su idioma, sus extras y el origen de la visita.
alter table public.quotes drop constraint quotes_created_by_type_check;
alter table public.quotes add constraint quotes_created_by_type_check
  check (created_by_type in ('ai', 'human', 'web'));
alter table public.quotes
  add column language text not null default 'es' check (language in ('es', 'en', 'pt')),
  add column extras jsonb not null default '[]'::jsonb,
  add column attribution jsonb not null default '{}'::jsonb;
comment on column public.quotes.extras is 'Extras elegidos en la web: offer_id, name, quantity, unit_price_cents. Van a la cuenta al confirmar; no entran en total_cents.';
comment on column public.quotes.attribution is 'Origen de la visita web: anonymous_id, utm, click_ids, page_url, user_agent.';
create index quotes_web_idx on public.quotes (property_id, created_at desc) where created_by_type = 'web';

-- Reserva abandonada: un solo recordatorio, 2 horas después.
alter table public.quote_followups drop constraint quote_followups_step_check;
alter table public.quote_followups add constraint quote_followups_step_check
  check (step in ('24h', '72h', '7d', 'web_2h'));
alter table public.quote_followups drop constraint quote_followups_cancel_reason_check;
alter table public.quote_followups add constraint quote_followups_cancel_reason_check
  check (cancel_reason is null or cancel_reason in
    ('guest_replied', 'paid', 'opted_out', 'quote_expired', 'lost', 'human_took_over', 'manual', 'replaced'));

alter table public.offer_impressions drop constraint offer_impressions_channel_check;
alter table public.offer_impressions add constraint offer_impressions_channel_check
  check (channel in ('whatsapp', 'guest_app', 'web'));

-- Fotos del alojamiento: las ve cualquiera en la web de reservas. Solo escribe el servidor.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('property-photos', 'property-photos', true, 3145728, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
