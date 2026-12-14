-- Día 8: respaldo iCal y Pxsol. Un evento externo es un solo bloqueo: si la tarea programada y
-- el botón "sincronizar ahora" corren a la vez, la segunda alta del mismo evento rebota acá en
-- lugar de duplicar el bloqueo (y descontar dos veces la misma noche).
-- iCal: único por calendario + UID del evento. Pxsol: único por alojamiento + id de la reserva.
create unique index if not exists inventory_blocks_ical_uid_uniq
  on public.inventory_blocks (feed_id, external_uid)
  where source = 'ical' and feed_id is not null and external_uid is not null;

create unique index if not exists inventory_blocks_pxsol_uid_uniq
  on public.inventory_blocks (property_id, external_uid)
  where source = 'pxsol' and external_uid is not null;

-- Para la exportación por token y la lectura de bloqueos por unidad.
create index if not exists inventory_blocks_unit_dates_idx
  on public.inventory_blocks (unit_id, starts_on, ends_on)
  where unit_id is not null;
