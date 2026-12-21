-- Día 16: satisfacción y reputación.
-- 1) Una sola encuesta de salida por estadía. 2) Comentarios que anota el equipo. 3) Qué textos ya leyó
-- la IA, para no leer dos veces lo mismo. 4) Resumen para el mapa de satisfacción.

create unique index survey_responses_nps_once
  on public.survey_responses (reservation_id) where nps is not null and reservation_id is not null;

-- Lo que un huésped le dijo a alguien del equipo.
create table public.feedback_notes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  unit_id uuid references public.units (id) on delete set null,
  reservation_id uuid references public.reservations (id) on delete set null,
  guest_id uuid references public.guests (id) on delete set null,
  body text not null check (length(trim(body)) between 3 and 1500),
  created_by uuid references auth.users (id) on delete set null,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index feedback_notes_property_idx on public.feedback_notes (property_id, created_at desc);
select private.org_table('feedback_notes', 'business',
  array['owner', 'manager', 'reception', 'agency_admin']::public.member_role[]);

-- Marca de lectura por texto. La escribe solo la tarea que lee.
create table public.feedback_reads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  source text not null check (source in ('survey', 'conversation', 'review', 'staff')),
  source_id uuid not null,
  status text not null check (status in ('read', 'failed')),
  attempts int not null default 1,
  items int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_id)
);
create index feedback_reads_property_idx on public.feedback_reads (property_id, status);
select private.org_table('feedback_reads', 'business');

create index feedback_items_source_idx on public.feedback_items (source, source_id);

-- Textos que todavía no se leyeron: encuestas, mensajes desde el check-in, reseñas y notas del equipo.
create or replace function public.pending_feedback(p_property_id uuid, p_limit int default 40)
returns table (
  source text, source_id uuid, body text, said_at timestamptz,
  guest_id uuid, reservation_id uuid, unit_id uuid, adults int, children int, context text
)
language sql stable set search_path to '' as $$
  with texts as (
    select 'survey'::text as source, r.id as source_id,
      concat_ws(E'\n',
        nullif(trim(r.answers ->> 'comentario'), ''),
        'Lo mejor: ' || nullif(trim(r.answers ->> 'mejor'), ''),
        'A mejorar: ' || nullif(trim(r.answers ->> 'mejorar'), '')) as body,
      r.created_at as said_at, r.guest_id, r.reservation_id, null::uuid as unit_id,
      case when r.nps is not null then 'encuesta después de la estadía, puso ' || r.nps || ' de 10'
           else 'durante la estadía, puso ' || r.score || ' de 5' end as context
    from public.survey_responses r
    where r.property_id = p_property_id
    union all
    select 'review', v.id, v.text, coalesce(v.published_at, v.created_at), null, null, null,
      'reseña pública' || coalesce(', puntaje ' || v.rating, '')
    from public.reviews v where v.property_id = p_property_id
    union all
    select 'staff', n.id, n.body, n.created_at, n.guest_id, n.reservation_id, n.unit_id,
      'lo anotó alguien del equipo'
    from public.feedback_notes n where n.property_id = p_property_id
    union all
    select 'conversation', m.id, coalesce(m.transcript, m.body), m.sent_at, c.guest_id, s.id, null,
      case when m.sent_at < s.checked_in_at + interval '12 hours' then 'mensaje recién llegado'
           when s.checked_out_at is not null and m.sent_at > s.checked_out_at then 'mensaje después de irse'
           else 'mensaje durante la estadía' end
    from public.messages m
    join public.conversations c on c.id = m.conversation_id and c.property_id = p_property_id
    join lateral (
      select r.id, r.checked_in_at, r.checked_out_at from public.reservations r
      where r.property_id = p_property_id and r.guest_id = c.guest_id
        and r.status in ('checked_in', 'checked_out')
        and r.checked_in_at <= m.sent_at
        and m.sent_at < coalesce(r.checked_out_at, now()) + interval '7 days'
      order by r.checked_in_at desc limit 1
    ) s on true
    where m.direction = 'in' and m.sent_at > now() - interval '60 days'
      and not (m.meta ? 'survey_answer')
  )
  select t.source, t.source_id, left(t.body, 3000), t.said_at, t.guest_id, t.reservation_id,
    coalesce(t.unit_id, (
      select ru.unit_id from public.reservation_units ru
      where ru.reservation_id = t.reservation_id and ru.unit_id is not null
      order by ru.active desc limit 1)),
    r.adults, r.children, t.context
  from texts t
  left join public.reservations r on r.id = t.reservation_id
  left join public.feedback_reads f on f.source = t.source and f.source_id = t.source_id
  where length(trim(t.body)) >= 8 and (f.id is null or (f.status = 'failed' and f.attempts < 3))
  order by t.said_at desc
  limit least(greatest(p_limit, 1), 200);
$$;

-- Guarda lo leído de un texto y lo marca, todo junto. Si ya estaba leído no hace nada.
create or replace function public.save_feedback(
  p_property_id uuid, p_source text, p_source_id uuid, p_said_at timestamptz,
  p_guest_id uuid, p_reservation_id uuid, p_unit_id uuid, p_segment text, p_items jsonb
) returns boolean language plpgsql set search_path to '' as $$
declare v_org uuid; v_id uuid;
begin
  select org_id into strict v_org from public.properties where id = p_property_id;
  insert into public.feedback_reads as f (org_id, property_id, source, source_id, status, items)
  values (v_org, p_property_id, p_source, p_source_id, 'read', jsonb_array_length(p_items))
  on conflict (source, source_id) do update
    set status = 'read', items = excluded.items, attempts = f.attempts + 1
    where f.status = 'failed'
  returning id into v_id;
  if v_id is null then return false; end if;
  insert into public.feedback_items (
    org_id, property_id, guest_id, reservation_id, unit_id, source, source_id,
    aspect, sentiment, severity, quote, journey_stage, segment, created_at)
  select v_org, p_property_id, p_guest_id, p_reservation_id, p_unit_id, p_source, p_source_id,
    x.aspect, x.sentiment, x.severity, x.quote, x.stage, p_segment, p_said_at
  from jsonb_to_recordset(p_items)
    as x (aspect text, sentiment smallint, severity text, quote text, stage text);
  return true;
end $$;

-- La lectura falló (respuesta mal armada): se reintenta hasta 3 veces.
create or replace function public.fail_feedback(p_property_id uuid, p_source text, p_source_id uuid)
returns void language sql set search_path to '' as $$
  insert into public.feedback_reads as f (org_id, property_id, source, source_id, status)
  select org_id, id, p_source, p_source_id, 'failed' from public.properties where id = p_property_id
  on conflict (source, source_id) do update set attempts = f.attempts + 1 where f.status = 'failed';
$$;

-- Todo lo que muestra el mapa, ya sumado. Respeta la seguridad por fila de quien pregunta.
create or replace function public.satisfaction_map(p_property_id uuid, p_from date)
returns jsonb language sql stable set search_path to '' as $$
  with p as (select timezone from public.properties where id = p_property_id),
  items as (
    select i.*, to_char(i.created_at at time zone p.timezone, 'YYYY-MM') as month
    from public.feedback_items i, p
    where i.property_id = p_property_id and i.created_at >= (p_from::timestamp at time zone p.timezone)
  ),
  answers as (
    select r.nps, r.score, s.kind, to_char(r.created_at at time zone p.timezone, 'YYYY-MM') as month
    from public.survey_responses r join public.surveys s on s.id = r.survey_id, p
    where r.property_id = p_property_id and r.created_at >= (p_from::timestamp at time zone p.timezone)
  )
  select jsonb_build_object(
    'nps', coalesce((select jsonb_agg(x order by x.month) from (
      select month, count(*)::int n, count(*) filter (where nps >= 9)::int promoters,
        count(*) filter (where nps <= 6)::int detractors
      from answers where nps is not null group by 1) x), '[]'),
    'pulse', coalesce((select jsonb_agg(x order by x.month) from (
      select month, count(*)::int n, sum(score)::int total, count(*) filter (where score <= 3)::int low
      from answers where kind = 'pulse' and score is not null group by 1) x), '[]'),
    'months', coalesce((select jsonb_agg(x) from (
      select month, aspect, count(*)::int n, sum(sentiment)::int total,
        count(*) filter (where sentiment < 0)::int negative
      from items group by 1, 2) x), '[]'),
    'units', coalesce((select jsonb_agg(x) from (
      select i.unit_id, u.name as unit, i.aspect, count(*)::int n, sum(i.sentiment)::int total,
        count(*) filter (where i.sentiment < 0)::int negative
      from items i join public.units u on u.id = i.unit_id group by 1, 2, 3) x), '[]'),
    'segments', coalesce((select jsonb_agg(x) from (
      select segment, aspect, count(*)::int n, sum(sentiment)::int total,
        count(*) filter (where sentiment < 0)::int negative,
        count(*) filter (where sentiment > 0)::int positive
      from items where segment is not null group by 1, 2) x), '[]'),
    'stages', coalesce((select jsonb_agg(x) from (
      select journey_stage as stage, aspect, count(*) filter (where sentiment > 0)::int positive,
        count(*) filter (where sentiment < 0)::int negative, count(*)::int n, sum(sentiment)::int total
      from items where journey_stage is not null group by 1, 2) x), '[]')
  );
$$;

revoke all on function public.pending_feedback(uuid, int) from public, anon, authenticated;
revoke all on function public.save_feedback(uuid, text, uuid, timestamptz, uuid, uuid, uuid, text, jsonb) from public, anon, authenticated;
revoke all on function public.fail_feedback(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.satisfaction_map(uuid, date) from public, anon;
grant execute on function public.pending_feedback(uuid, int) to service_role;
grant execute on function public.save_feedback(uuid, text, uuid, timestamptz, uuid, uuid, uuid, text, jsonb) to service_role;
grant execute on function public.fail_feedback(uuid, text, uuid) to service_role;
grant execute on function public.satisfaction_map(uuid, date) to authenticated, service_role;
