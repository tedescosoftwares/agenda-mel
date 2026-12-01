-- 300 · O passe de instalação (4.91)
--
-- No iPhone, o app instalado na tela de início não enxerga a sessão do Safari: a cliente instalava e, ao abrir pelo
-- ícone, tinha de entrar de novo. O passe leva a sessão junto: enquanto ela está logada no navegador, a função
-- `acesso` gera um passe de uso único e o site o coloca no endereço de abertura do app instalado. Na primeira
-- abertura pelo ícone o passe vira a sessão dela e morre. Vale 7 dias e uma vez só; o banco guarda apenas o hash.
-- Só a chave de serviço (a função acesso) mexe aqui.

create table if not exists public.acesso_passes (
  hash text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default now() + interval '7 days',
  usado_em timestamptz
);
create index if not exists acesso_passes_conta on public.acesso_passes (user_id);
alter table public.acesso_passes enable row level security;
revoke all on public.acesso_passes from anon, authenticated;

-- guarda um passe novo (os vencidos somem; os outros da conta seguem valendo até vencer, para um ícone já instalado não morrer)
create or replace function public.acesso_passe_guardar(conta_ uuid, hash_ text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.acesso_passes where expira_em < now() - interval '1 day';
  insert into public.acesso_passes (hash, user_id) values (hash_, conta_);
end $$;
revoke execute on function public.acesso_passe_guardar(uuid, text) from public, anon, authenticated;

-- usa o passe: devolve a conta uma única vez
create or replace function public.acesso_passe_usar(hash_ text)
returns uuid language sql security definer set search_path = public as $$
  update public.acesso_passes set usado_em = now()
   where hash = hash_ and usado_em is null and expira_em > now()
  returning user_id;
$$;
revoke execute on function public.acesso_passe_usar(text) from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.acesso_passe_guardar(uuid, text) to service_role;
    grant execute on function public.acesso_passe_usar(text) to service_role;
  end if;
end $$;

notify pgrst, 'reload schema';
do $$ begin raise notice '300: acesso_passes — o passe que leva a sessão para o app instalado'; end $$;
