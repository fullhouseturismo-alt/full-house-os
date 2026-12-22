-- Día 18: biblioteca de creativos, anuncios que se suben en pausa y se activan con aprobación, y reglas
-- de pauta que nacen en modo prueba.

-- ---------- Creativos ----------
alter table public.creatives
  add column format text check (format in ('reel', 'static', 'carousel')),
  add column wa_message text check (length(wa_message) <= 300),
  add column source text not null default 'upload' check (source in ('upload', 'ai', 'platform')),
  add column file_mime text,
  add column file_bytes bigint,
  add column created_by uuid references auth.users (id) on delete set null;
comment on column public.creatives.wa_message is 'Mensaje que el huésped ya encuentra escrito al tocar el anuncio (sin el código, que se agrega al publicar).';
comment on column public.creatives.source is 'upload: archivo subido. ai: nació de un brief. platform: ya estaba publicado en la cuenta.';
update public.creatives set source = 'platform',
  format = case kind when 'video' then 'reel' when 'carousel' then 'carousel' else 'static' end;
create index creatives_property_idx on public.creatives (property_id, created_at desc);
create index ads_creative_idx on public.ads (creative_id) where creative_id is not null;

-- Archivos de anuncios: privados. Primera carpeta, la organización. Solo escribe el servidor (el
-- navegador sube con un permiso firmado para un archivo puntual).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('creatives', 'creatives', false, 52428800,
  array['image/jpeg', 'image/png', 'video/mp4', 'video/quicktime'])
on conflict (id) do nothing;
create policy "creatives: lectura del área marketing" on storage.objects for select to authenticated
using (
  bucket_id = 'creatives'
  and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
  and public.can_read(((storage.foldername(name))[1])::uuid, 'marketing')
);

-- ---------- Publicaciones ----------
-- Un anuncio armado en el panel. Sube en pausa y se activa recién cuando alguien de Full House aprueba.
create table public.ad_publications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  property_id uuid not null references public.properties (id) on delete cascade,
  creative_id uuid not null references public.creatives (id) on delete cascade,
  ad_set_id uuid not null references public.ad_sets (id) on delete cascade,
  ad_name text not null,
  headline text not null check (length(headline) between 1 and 60),
  body text not null check (length(body) between 1 and 1500),
  wa_message text not null check (length(wa_message) between 1 and 300),
  ad_code text not null unique check (ad_code ~ '^[A-Z0-9]{6}$'),
  status text not null default 'draft'
    check (status in ('draft', 'uploading', 'processing', 'paused', 'active', 'failed', 'discarded')),
  simulated boolean not null default false,
  external_media_id text,
  external_creative_id text,
  external_ad_id text,
  error text,
  claimed_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_by_email text,
  approved_by uuid references auth.users (id) on delete set null,
  approved_by_email text,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Nada queda activo sin que conste quién lo aprobó y cuándo.
  constraint ad_publications_approved check (status <> 'active' or (approved_at is not null and approved_by_email is not null))
);
create index ad_publications_property_idx on public.ad_publications (property_id, status, created_at desc);
create index ad_publications_creative_idx on public.ad_publications (creative_id);
create index ad_publications_external_idx on public.ad_publications (external_ad_id) where external_ad_id is not null;
select private.org_table('ad_publications', 'marketing');

-- ---------- Reglas ----------
alter table public.automation_rules
  add column created_by uuid references auth.users (id) on delete set null,
  add column live_by_email text,
  add column live_at timestamptz,
  add column last_run_at timestamptz,
  add column last_run jsonb;
comment on column public.automation_rules.mode is 'dry_run: solo anota lo que habría hecho. live: actúa. Pasarla a live lo hace solo Full House.';
alter table public.rule_runs
  add column target_name text,
  add column target_level text check (target_level in ('ad', 'adset'));
create index automation_rules_property_idx on public.automation_rules (property_id);
create index rule_runs_rule_idx on public.rule_runs (rule_id, evaluated_at desc);
create index rule_runs_org_idx on public.rule_runs (org_id, evaluated_at desc);

-- El hotel puede crear y cambiar reglas en modo prueba. Una regla que actúa la maneja solo Full House.
drop policy automation_rules_insert on public.automation_rules;
create policy automation_rules_insert on public.automation_rules for insert to authenticated
with check (
  public.can_read(org_id, 'marketing') and (
    public.has_org_role(org_id, '{agency_admin}'::public.member_role[])
    or (mode = 'dry_run' and public.has_org_role(org_id, '{owner,manager}'::public.member_role[]))
  )
);
drop policy automation_rules_update on public.automation_rules;
create policy automation_rules_update on public.automation_rules for update to authenticated
using (
  public.can_read(org_id, 'marketing') and (
    public.has_org_role(org_id, '{agency_admin}'::public.member_role[])
    or (mode = 'dry_run' and public.has_org_role(org_id, '{owner,manager}'::public.member_role[]))
  )
)
with check (
  public.can_read(org_id, 'marketing') and (
    public.has_org_role(org_id, '{agency_admin}'::public.member_role[])
    or (mode = 'dry_run' and public.has_org_role(org_id, '{owner,manager}'::public.member_role[]))
  )
);

-- Las dos reglas de la demo pasan al formato nuevo.
update public.automation_rules set
  scope = jsonb_build_object('level', scope ->> 'nivel'),
  condition = jsonb_build_object('metric', condition ->> 'metrica', 'op', condition ->> 'op',
    'value', condition -> 'valor', 'unit', 'abs', 'days', case when (condition ->> 'dias')::int < 7 then 7 else (condition ->> 'dias')::int end, 'every_day', false)
where condition ? 'metrica';
