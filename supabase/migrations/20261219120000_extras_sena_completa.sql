-- Los extras que van con la seña se cobran al 100% por adelantado (decisión de Matías, 15/12/2026).
-- El cálculo vive en el dominio; acá solo se actualizan las notas de las columnas.
comment on column public.offers.pay_at_property is
  'true: se paga en el hotel. false: se cobra entero con la seña. null: según la categoría (src/domain/booking-engine/extras.ts).';
comment on column public.quotes.extras is
  'Extras elegidos en la web: offer_id, name, quantity, unit_price_cents, with_deposit. No entran en total_cents (alojamiento): se cargan en la cuenta al confirmar. Los que tienen with_deposit están sumados enteros en deposit_cents.';
