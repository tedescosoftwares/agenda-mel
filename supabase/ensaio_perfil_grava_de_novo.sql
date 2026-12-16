-- Ensaio da 404: quem está logada consegue gravar o próprio perfil. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_perfil_grava_de_novo.sql
-- (Num banco sem as permissões padrão do Supabase, o ensaio empresta leitura a "authenticated" só dentro da transação.)
begin;
do $$
declare cli uuid; n int;
begin
  select id into cli from public.profiles where role = 'cliente' order by id limit 1;
  if cli is null then raise exception 'o ensaio precisa de uma cliente'; end if;
  -- A: a causa continua lá (coluna calculada + gatilho de antes de atualizar), e a permissão voltou
  if not exists (select 1 from pg_attribute a where a.attrelid = 'public.profiles'::regclass and a.attname = 'phone_chave' and a.attgenerated = 's') then
    raise exception 'A: profiles.phone_chave devia ser coluna calculada'; end if;
  select count(*) into n from pg_trigger t where t.tgrelid = 'public.profiles'::regclass and not t.tgisinternal and (t.tgtype & 2) = 2 and (t.tgtype & 16) = 16;
  if n = 0 then raise notice '  (aqui não há gatilho de antes de atualizar em profiles: o erro não apareceria neste banco)'; end if;
  if not has_function_privilege('authenticated', 'public.telefone_chave(text)', 'execute') then raise exception 'A: authenticated ainda não executa telefone_chave'; end if;
  if has_function_privilege('anon', 'public.telefone_chave(text)', 'execute') then raise exception 'A: anon não precisa executar telefone_chave'; end if;
  raise notice 'A a coluna calculada e o gatilho continuam; quem está logada voltou a poder executar telefone_chave (anon não)';
  perform set_config('ensaio.cli', cli::text, true);
end $$;
grant select on all tables in schema public to authenticated;
grant update (cpf, nascimento, accepts_reminders) on public.profiles to authenticated;
select set_config('request.jwt.claim.sub', current_setting('ensaio.cli'), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('ensaio.cli'), 'role', 'authenticated')::text, true);
set local role authenticated;
-- B: as gravações diretas que a tela faz
update public.profiles set cpf = '52998224725' where id = current_setting('ensaio.cli')::uuid;
update public.profiles set nascimento = '1990-04-12' where id = current_setting('ensaio.cli')::uuid;
update public.profiles set accepts_reminders = not accepts_reminders where id = current_setting('ensaio.cli')::uuid;
reset role;
do $$
declare p public.profiles%rowtype;
begin
  select * into p from public.profiles where id = current_setting('ensaio.cli')::uuid;
  if p.cpf is distinct from '52998224725' or p.nascimento is distinct from date '1990-04-12' then raise exception 'B: não gravou: cpf %, nascimento %', p.cpf, p.nascimento; end if;
  raise notice 'B a cliente grava o CPF, o nascimento e os lembretes no próprio perfil';
  raise notice 'tudo certo';
end $$;
rollback;
