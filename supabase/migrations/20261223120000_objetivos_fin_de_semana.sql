-- Fechas flojas: objetivo de ocupación separado para fin de semana (noches de viernes y sábado) y para
-- días de semana, y cuántos días hacia adelante se mira. occupancy_target pasa a ser el de días de semana.
alter table public.contact_policies
  add column weekend_occupancy_target numeric not null default 0.70
    check (weekend_occupancy_target between 0.1 and 1),
  add column gap_horizon_days int not null default 30
    check (gap_horizon_days between 14 and 56);

comment on column public.contact_policies.occupancy_target is 'Ocupación objetivo de días de semana (domingo a jueves a la noche).';
comment on column public.contact_policies.weekend_occupancy_target is 'Ocupación objetivo de fin de semana (noches de viernes y sábado).';
comment on column public.contact_policies.gap_horizon_days is 'Fechas flojas: hasta cuántos días hacia adelante se mira.';

alter table public.gap_fill_proposals
  add column weekday_occupancy numeric,
  add column weekend_occupancy numeric,
  add column weekend_target numeric;
