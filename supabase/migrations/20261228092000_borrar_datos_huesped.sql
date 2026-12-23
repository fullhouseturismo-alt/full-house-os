-- Ley 25.326: borrar los datos personales de un huésped cuando los pide. Las cuentas (reservas, pagos,
-- métricas) quedan sin nombre. Se conserva solo lo que la ley obliga: facturas y registro de pasajeros
-- hasta que vence su plazo (de eso se ocupa la limpieza diaria).
alter table public.guests add column erased_at timestamptz;
alter table public.guest_file_trash add column bucket text not null default 'guest-docs' check (bucket in ('guest-docs', 'media'));

create function public.erase_guest(p_guest uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  g public.guests;
  v_ids uuid[];
  v_conv uuid[];
  v_res uuid[];
  v_find text[];
  v_kept int;
  v_invoices int;
begin
  select * into g from public.guests where id = p_guest and merged_into is null for update;
  if not found then raise exception 'no_existe' using errcode = 'P0002'; end if;
  if g.org_id not in (select public.orgs_with_role(array['owner', 'manager', 'agency_admin']::public.member_role[])) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if g.erased_at is not null then raise exception 'ya_borrado' using errcode = '22023'; end if;

  select array_agg(id) into v_ids from public.guests where id = p_guest or merged_into = p_guest;
  select coalesce(array_agg(id), '{}') into v_conv from public.conversations where guest_id = any(v_ids);
  select coalesce(array_agg(id), '{}') into v_res from public.reservations where guest_id = any(v_ids);

  -- Quien administra un solo alojamiento no borra datos que también usa otro.
  if exists (
    select 1 from (
      select property_id from public.reservations where id = any(v_res)
      union select property_id from public.conversations where id = any(v_conv)
    ) x where x.property_id not in (select public.my_property_ids_as(array['owner', 'manager']::public.member_role[]))
  ) then raise exception 'sin_permiso' using errcode = '42501'; end if;

  if exists (select 1 from public.reservations r join public.properties p on p.id = r.property_id
    where r.id = any(v_res) and r.status in ('tentative', 'confirmed', 'checked_in')
      and r.check_out >= (now() at time zone p.timezone)::date
  ) then raise exception 'estadia_abierta' using errcode = '22023'; end if;

  -- Con qué buscarlo en los avisos crudos de los proveedores.
  select coalesce(array_agg(distinct v), '{}') into v_find from (
    select ltrim(value, '+') as v from public.guest_identities where guest_id = any(v_ids) and length(value) >= 7
    union select ltrim(phone_e164, '+') from public.guests where id = any(v_ids) and phone_e164 is not null
    union select email from public.guests where id = any(v_ids) and email is not null
    union select external_thread_id from public.conversations where id = any(v_conv) and length(external_thread_id) >= 7
    union select external_id from public.messages where conversation_id = any(v_conv) and external_id is not null
  ) x where v is not null;
  update public.webhook_events w set payload = '{}', error = null, processed_at = coalesce(w.processed_at, now())
  where w.payload <> '{}' and exists (select 1 from unnest(v_find) f where strpos(w.payload::text, f) > 0);

  -- Conversaciones
  insert into public.guest_file_trash (path, bucket)
  select distinct media_path, 'media' from public.messages where conversation_id = any(v_conv) and media_path is not null
  on conflict do nothing;
  delete from public.ai_corrections where conversation_id = any(v_conv);
  delete from public.bot_unknown_questions where conversation_id = any(v_conv);
  update public.messages set body = case when body is null then null else '(borrado)' end, transcript = null, media_path = null,
    meta = '{}', external_id = case when external_id is null then null else 'borrado:' || id end
  where conversation_id = any(v_conv);
  update public.conversations set external_thread_id = 'borrado:' || id, summary = null, intent = null, referral = null,
    status = 'closed', assigned_user_id = null where id = any(v_conv);
  update public.opportunities set occasion = null, children_ages = null, objections = '{}', score_reasons = '[]'
  where guest_id = any(v_ids);
  update public.quote_followups set body = null, status = case when status = 'scheduled' then 'cancelled' else status end,
    cancel_reason = case when status = 'scheduled' then 'manual' else cancel_reason end
  where guest_id = any(v_ids);

  -- Estadías
  update public.reservations set special_requests = null, children_ages = null, key_info = null,
    guest_token = encode(extensions.gen_random_bytes(24), 'hex') where id = any(v_res);
  update public.quotes set attribution = '{}' where guest_id = any(v_ids);
  update public.tasks set details = null where reservation_id = any(v_res);
  delete from public.guest_registrations r where (r.guest_id = any(v_ids) or r.reservation_id = any(v_res))
    and (r.retain_until is null or r.retain_until < current_date);
  select count(*) into v_kept from public.guest_registrations r where r.guest_id = any(v_ids) or r.reservation_id = any(v_res);
  select count(*) into v_invoices from public.invoices where reservation_id = any(v_res);
  update public.payments set raw = null where reservation_id = any(v_res);

  -- Opiniones: queda el número, no lo que escribió
  update public.survey_responses set answers = '{}' where guest_id = any(v_ids) or reservation_id = any(v_res);
  update public.feedback_items set quote = null where guest_id = any(v_ids) or reservation_id = any(v_res);
  delete from public.feedback_notes where guest_id = any(v_ids) or reservation_id = any(v_res);

  -- Rastro web, permisos y listas
  update public.events set anonymous_id = null, click_ids = '{}', properties = properties - array['url', 'referrer', 'text']
  where guest_id = any(v_ids);
  delete from public.tracking_refs where guest_id = any(v_ids);
  delete from public.retargeting_members where guest_id = any(v_ids);
  delete from public.email_signups where guest_id = any(v_ids) or lower(email) = lower(g.email);
  update public.email_events set raw = null where guest_id = any(v_ids);
  update public.consents set ip = null where guest_id = any(v_ids);
  update public.journey_runs set status = case when status in ('scheduled', 'running') then 'cancelled' else status end
  where guest_id = any(v_ids);
  delete from public.outbox o where o.status in ('pending', 'failed')
    and exists (select 1 from unnest(v_ids) i where strpos(o.payload::text, i::text) > 0);
  update public.outbox o set payload = '{}', response = null
  where exists (select 1 from unnest(v_find || v_ids::text[]) f where strpos(o.payload::text, f) > 0);
  update public.audit_log set diff = '{}' where org_id = g.org_id and entity in ('guest', 'guests') and entity_id = any(v_ids);
  delete from public.guest_identities where guest_id = any(v_ids);

  update public.guests set first_name = null, last_name = null, display_name = 'Datos borrados', email = null, phone_e164 = null,
    country = null, city = null, birthday = null, notes = null, segment = null, persona_id = null, tags = '{}', preferences = '{}',
    has_children = null, children_ages = null, has_pets = null, timezone = null, erased_at = now()
  where id = any(v_ids);

  insert into public.audit_log (org_id, user_id, action, entity, entity_id, diff)
  values (g.org_id, auth.uid(), 'guest_erased', 'guest', p_guest,
    jsonb_build_object('registrations_kept', v_kept, 'invoices_kept', v_invoices, 'conversations', cardinality(v_conv)));
  return jsonb_build_object('registrations_kept', v_kept, 'invoices_kept', v_invoices);
end;
$$;
revoke execute on function public.erase_guest(uuid) from public, anon;
grant execute on function public.erase_guest(uuid) to authenticated;
