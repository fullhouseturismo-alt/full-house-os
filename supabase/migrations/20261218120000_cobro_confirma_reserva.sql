-- Una reserva con plata adentro no puede seguir como "Sin seña". La regla vive en la base para que
-- valga por cualquier camino: mostrador, seña online, alta a mano o importador.
-- Es un UPDATE aparte (no un BEFORE) para que corran los triggers que miran el cambio de estado.
create or replace function public.confirm_on_payment()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.reservations set status = 'confirmed' where id = new.id and status = 'tentative';
  if found then
    insert into public.audit_log (org_id, action, entity, entity_id, diff)
    values (new.org_id, 'reservation_confirmed', 'reservation', new.id,
      jsonb_build_object('from', 'tentative', 'to', 'confirmed', 'source', 'payment'));
  end if;
  return null;
end;
$$;
revoke execute on function public.confirm_on_payment() from public, anon, authenticated;

create trigger reservations_confirm_on_payment
  after insert or update of paid_cents on public.reservations
  for each row when (new.status = 'tentative' and new.paid_cents > 0)
  execute function public.confirm_on_payment();

-- Las que ya habían quedado mal.
with fixed as (
  update public.reservations set status = 'confirmed'
  where status = 'tentative' and paid_cents > 0
  returning id, org_id
)
insert into public.audit_log (org_id, action, entity, entity_id, diff)
select org_id, 'reservation_confirmed', 'reservation', id,
  jsonb_build_object('from', 'tentative', 'to', 'confirmed', 'source', 'payment')
from fixed;
