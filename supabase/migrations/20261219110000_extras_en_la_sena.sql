-- Extras en la seña (decisión de Matías, 15/12/2026): lo que se elige al reservar entra al total y la seña
-- se calcula sobre ese total. El hotel puede marcar cualquier extra como "se paga en el hotel".
-- offers ya tiene RLS: lo cambian el dueño, el encargado y Full House.
alter table public.offers add column pay_at_property boolean;
comment on column public.offers.pay_at_property is
  'true: se paga en el hotel y no entra en la seña. false: entra en la seña. null: según la categoría (src/domain/booking-engine/extras.ts).';
comment on column public.quotes.extras is
  'Extras elegidos en la web: offer_id, name, quantity, unit_price_cents, with_deposit. No entran en total_cents (alojamiento): se cargan en la cuenta al confirmar. Los que tienen with_deposit entran en la base de deposit_cents.';
