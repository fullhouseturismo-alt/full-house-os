-- Día 2: ajustes. Las referencias a tipos de unidad y unidades pasan de "restrict" a "no action":
-- igual impiden borrar una unidad con reservas, pero dejan borrar un hotel completo en cascada.
-- Y la ayuda private.org_table fija su search_path.

alter table public.units drop constraint units_unit_type_id_fkey,
  add constraint units_unit_type_id_fkey foreign key (unit_type_id) references public.unit_types (id);
alter table public.reservations drop constraint reservations_unit_type_id_fkey,
  add constraint reservations_unit_type_id_fkey foreign key (unit_type_id) references public.unit_types (id);
alter table public.reservation_units drop constraint reservation_units_unit_id_fkey,
  add constraint reservation_units_unit_id_fkey foreign key (unit_id) references public.units (id);

alter function private.org_table(text, text, public.member_role[]) set search_path = '';
