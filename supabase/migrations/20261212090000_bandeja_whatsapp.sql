-- Día 4: bandeja y WhatsApp.
-- 1. Las horas de cada conversación (último mensaje, último entrante, último saliente y
--    vencimiento de la ventana de 24 h) las mantiene un disparador sobre messages: nadie las
--    calcula a mano.
-- 2. awaiting_reply: el huésped escribió y todavía nadie le respondió (filtro "sin responder").
-- 3. Espacio privado "media" para audios e imágenes: carpeta = org_id, se lee con el área business.
-- 4. response_times(): tiempos de respuesta por franja horaria, canal y responsable.

alter table public.conversations
  add column last_outbound_at timestamptz,
  add column awaiting_reply boolean generated always as (
    last_inbound_at is not null and (last_outbound_at is null or last_inbound_at > last_outbound_at)
  ) stored;

create index conversations_awaiting_idx on public.conversations (property_id, awaiting_reply, last_message_at desc);

alter table public.messages add column meta jsonb not null default '{}'::jsonb;

-- Un borrador del vendedor (propuesto o rechazado) no cuenta como respuesta.
create or replace function private.touch_conversation_from_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.direction = 'in' then
    update public.conversations c
       set last_message_at = greatest(coalesce(c.last_message_at, new.sent_at), new.sent_at),
           last_inbound_at = greatest(coalesce(c.last_inbound_at, new.sent_at), new.sent_at),
           service_window_expires_at = greatest(coalesce(c.last_inbound_at, new.sent_at), new.sent_at) + interval '24 hours'
     where c.id = new.conversation_id;
  elsif new.draft_status is null or new.draft_status in ('approved', 'edited') then
    update public.conversations c
       set last_message_at = greatest(coalesce(c.last_message_at, new.sent_at), new.sent_at),
           last_outbound_at = greatest(coalesce(c.last_outbound_at, new.sent_at), new.sent_at)
     where c.id = new.conversation_id;
  end if;
  return new;
end;
$$;

create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function private.touch_conversation_from_message();

-- Los datos que ya existen (demo): último saliente real de cada conversación.
update public.conversations c
   set last_outbound_at = m.last_out
  from (
    select conversation_id, max(sent_at) as last_out
      from public.messages
     where direction = 'out' and (draft_status is null or draft_status in ('approved', 'edited'))
     group by conversation_id
  ) m
 where m.conversation_id = c.id;

-- Espacio para audios e imágenes. Privado: se entra con link firmado y RLS.
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 26214400)
on conflict (id) do nothing;

create policy "media: lectura del área business"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'media'
    and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
    and public.can_read(((storage.foldername(name))[1])::uuid, 'business')
  );

-- Tiempos de respuesta: para cada vez que el huésped escribe (uno o varios mensajes seguidos),
-- cuánto tardó la primera respuesta. Franja según la hora local del alojamiento.
create or replace function public.response_times(p_property_id uuid, p_from timestamptz)
returns table (
  band text,
  channel public.channel,
  responder public.sender_type,
  replies bigint,
  first_replies bigint,
  median_seconds numeric,
  avg_seconds numeric,
  first_median_seconds numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  with m as (
    select msg.conversation_id, msg.direction, msg.sender_type, msg.sent_at, c.channel, p.timezone,
           count(*) filter (where msg.direction = 'out') over w
             - case when msg.direction = 'out' then 1 else 0 end as outs_before
      from public.messages msg
      join public.conversations c on c.id = msg.conversation_id
      join public.properties p on p.id = c.property_id
     where c.property_id = p_property_id
       and msg.sent_at >= p_from
       and (msg.draft_status is null or msg.draft_status in ('approved', 'edited'))
    window w as (partition by msg.conversation_id order by msg.sent_at, msg.id rows unbounded preceding)
  ),
  waits as (
    select conversation_id, outs_before as g, min(sent_at) as started, min(channel::text)::public.channel as channel,
           min(timezone) as tz
      from m where direction = 'in' group by conversation_id, outs_before
  ),
  answers as (
    select distinct on (conversation_id, outs_before) conversation_id, outs_before as g, sent_at, sender_type
      from m where direction = 'out' order by conversation_id, outs_before, sent_at
  ),
  pairs as (
    select w.channel, a.sender_type,
           extract(epoch from a.sent_at - w.started) as secs,
           w.g = min(w.g) over (partition by w.conversation_id) as is_first,
           case
             when extract(hour from w.started at time zone w.tz) < 8 then 'madrugada'
             when extract(hour from w.started at time zone w.tz) < 13 then 'mañana'
             when extract(hour from w.started at time zone w.tz) < 20 then 'tarde'
             else 'noche'
           end as band
      from waits w join answers a on a.conversation_id = w.conversation_id and a.g = w.g
  )
  select band, channel, sender_type, count(*), count(*) filter (where is_first),
         round(percentile_cont(0.5) within group (order by secs)::numeric, 0),
         round(avg(secs)::numeric, 0),
         round((percentile_cont(0.5) within group (order by secs) filter (where is_first))::numeric, 0)
    from pairs
   group by band, channel, sender_type
   order by band, channel, sender_type;
$$;

revoke execute on function public.response_times(uuid, timestamptz) from public, anon;
grant execute on function public.response_times(uuid, timestamptz) to authenticated, service_role;
