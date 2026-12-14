-- Día 8: en Channex cada plan de tarifa pertenece a un tipo de habitación. Nuestro plan vale para
-- todos los tipos, así que un plan se mapea una vez por tipo de unidad: channel_mappings suma
-- unit_type_id (solo para local_kind = 'rate_plan') y meta (modo de venta y ocupaciones del plan
-- en Channex, para armar el envío de tarifas).

alter table public.channel_mappings
  add column unit_type_id uuid references public.unit_types (id) on delete cascade,
  add column meta jsonb not null default '{}'::jsonb;

alter table public.channel_mappings
  drop constraint channel_mappings_connection_id_local_kind_local_id_key;

-- Los mapeos de demostración viejos (plan sin tipo) no sirven con este modelo.
delete from public.channel_mappings where local_kind = 'rate_plan' and unit_type_id is null;

alter table public.channel_mappings
  add constraint channel_mappings_local_unique
    unique nulls not distinct (connection_id, local_kind, local_id, unit_type_id),
  add constraint channel_mappings_external_unique
    unique (connection_id, local_kind, external_id),
  add constraint channel_mappings_rate_plan_type
    check ((local_kind = 'rate_plan') = (unit_type_id is not null));

create index channel_mappings_unit_type_idx on public.channel_mappings (unit_type_id);
