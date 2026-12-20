-- Día 14: tema del pedido (para contar la única oferta antes de llegar) y tabla de probabilidades
-- por hotel (reglas iniciales del valor esperado; si está vacía valen las del código).
alter table public.contact_log add column topic text;
alter table public.contact_policies add column probability_rules jsonb not null default '{}'::jsonb;
