-- Copiloto V5: execute somente após revisão e aprovação.
create table if not exists public.abordagem_personas (
 id uuid primary key default gen_random_uuid(),
 nome text not null check (char_length(btrim(nome)) between 1 and 80),
 ajustes jsonb not null,
 atualizado_em timestamptz not null default now(),
 constraint abordagem_personas_ajustes check (
 jsonb_typeof(ajustes) = 'object' and ajustes ?& array['formalidade','concisao','empatia','assertividade','persuasao','curiosidade','energia','humor'] and
 case when jsonb_typeof(ajustes->'formalidade') = 'number' then (ajustes->>'formalidade')::numeric between 0 and 100 and trunc((ajustes->>'formalidade')::numeric) = (ajustes->>'formalidade')::numeric else false end and
 case when jsonb_typeof(ajustes->'concisao') = 'number' then (ajustes->>'concisao')::numeric between 0 and 100 and trunc((ajustes->>'concisao')::numeric) = (ajustes->>'concisao')::numeric else false end and
 case when jsonb_typeof(ajustes->'empatia') = 'number' then (ajustes->>'empatia')::numeric between 0 and 100 and trunc((ajustes->>'empatia')::numeric) = (ajustes->>'empatia')::numeric else false end and
 case when jsonb_typeof(ajustes->'assertividade') = 'number' then (ajustes->>'assertividade')::numeric between 0 and 100 and trunc((ajustes->>'assertividade')::numeric) = (ajustes->>'assertividade')::numeric else false end and
 case when jsonb_typeof(ajustes->'persuasao') = 'number' then (ajustes->>'persuasao')::numeric between 0 and 100 and trunc((ajustes->>'persuasao')::numeric) = (ajustes->>'persuasao')::numeric else false end and
 case when jsonb_typeof(ajustes->'curiosidade') = 'number' then (ajustes->>'curiosidade')::numeric between 0 and 100 and trunc((ajustes->>'curiosidade')::numeric) = (ajustes->>'curiosidade')::numeric else false end and
 case when jsonb_typeof(ajustes->'energia') = 'number' then (ajustes->>'energia')::numeric between 0 and 100 and trunc((ajustes->>'energia')::numeric) = (ajustes->>'energia')::numeric else false end and
 case when jsonb_typeof(ajustes->'humor') = 'number' then (ajustes->>'humor')::numeric between 0 and 100 and trunc((ajustes->>'humor')::numeric) = (ajustes->>'humor')::numeric else false end
 and (ajustes - array['formalidade','concisao','empatia','assertividade','persuasao','curiosidade','energia','humor']) = '{}'::jsonb
 )
);
alter table public.abordagem_personas enable row level security;
revoke all on public.abordagem_personas from public,anon,authenticated;
grant select,insert,update,delete on public.abordagem_personas to service_role;
notify pgrst,'reload schema';
