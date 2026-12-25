-- Igualar el precio de Booking con un límite. Cada captura que el vendedor revisó queda acá: si se
-- igualó, cuánto se descontó; si no, por qué pasó a una persona. La captura es el mensaje que mandó
-- el huésped (message_id): no se copia, así se borra junto con la charla.
create table public.price_matches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  quote_id uuid references public.quotes (id) on delete cascade,
  unit_type_id uuid references public.unit_types (id) on delete set null,
  check_in date not null,
  check_out date not null,
  currency text not null check (currency in ('ARS', 'USD')),
  -- matched: igualado. El resto pasó a una persona; below_limit, no_fees y rule son capturas que
  -- coincidían con lo cotizado, así que también prueban que Booking estaba más barato.
  outcome text not null check (outcome in ('matched', 'below_limit', 'no_fees', 'rule', 'mismatch', 'unreadable')),
  normal_cents bigint not null check (normal_cents > 0),
  booking_cents bigint check (booking_cents > 0),
  limit_cents bigint,
  discount_cents bigint not null generated always as
    (case when outcome = 'matched' then normal_cents - booking_cents else 0 end) stored,
  refundable boolean,
  detail text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in),
  check (outcome in ('mismatch', 'unreadable') or booking_cents is not null)
);
create index price_matches_property_idx on public.price_matches (property_id, created_at desc);
create index price_matches_stay_idx on public.price_matches (property_id, check_out);
create index price_matches_conversation_idx on public.price_matches (conversation_id);
create index price_matches_message_idx on public.price_matches (message_id);
create index price_matches_quote_idx on public.price_matches (quote_id);
create index price_matches_unit_type_idx on public.price_matches (unit_type_id);
create index price_matches_org_idx on public.price_matches (org_id);

-- Solo lectura desde el panel: el registro lo escribe el sistema y nadie lo retoca.
select private.org_table('price_matches', 'business');
revoke insert, update, delete on public.price_matches from authenticated;
create policy price_matches_property on public.price_matches as restrictive for all to authenticated
  using (property_id in (select public.my_property_ids()));
