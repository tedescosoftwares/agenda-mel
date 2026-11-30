-- 287 · A montagem da Plataforma conferida na abertura (4.63)
--
-- Na montagem (286), cadastrar um serviço devolveu "new row violates row-level security policy for table services":
-- a regra de serviços pergunta is_admin_do_salao(), que pergunta meus_saloes(), e por algum motivo o banco no ar não
-- estava contando a montagem. Esta migração regrava as três funções da cadeia como devem estar (a 015, a 279 e a 286
-- juntas, sem mudar nada para quem é dona, admin ou recepção) e cria a conferência que a tela faz ao abrir a montagem:
-- se a licença não estiver valendo, a tela diz o que falta em vez de deixar o erro aparecer só na hora de salvar.

create or replace function public.meus_saloes()
returns setof uuid
language sql
stable
security definer set search_path = public
as $$
  select salon_id from public.salon_members
  where user_id = auth.uid() and papel in ('admin', 'recepcao')
  union
  select id from public.salons where owner_id = auth.uid()
  union
  select m.salon_id from public.plataforma_montagens m
  where m.user_id = auth.uid() and m.ate > now()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'plataforma');
$$;
grant execute on function public.meus_saloes() to authenticated;

create or replace function public.is_admin_do_salao(salao uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select salao is not null and exists (
    select 1 from public.meus_saloes() s where s = salao
  );
$$;
grant execute on function public.is_admin_do_salao(uuid) to authenticated;

create or replace function public.papel_no_salao(salao uuid)
returns text
language sql
stable
security definer set search_path = public
as $$
  select case
    when exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid()) then 'dona'
    when exists (select 1 from public.plataforma_montagens m where m.salon_id = salao and m.user_id = auth.uid() and m.ate > now())
         and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'plataforma') then 'admin'
    else (select m.papel from public.salon_members m where m.salon_id = salao and m.user_id = auth.uid() and m.papel in ('admin', 'recepcao') limit 1)
  end;
$$;
revoke execute on function public.papel_no_salao(uuid) from public, anon;
grant execute on function public.papel_no_salao(uuid) to authenticated;

-- abre (ou renova) a montagem e devolve como o banco está enxergando esta conta neste salão
create or replace function public.plataforma_montagem_abrir(salao uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  ate_ timestamptz;
  regras jsonb;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if not exists (select 1 from public.salons where id = salao) then raise exception 'Salão não encontrado.'; end if;
  insert into public.plataforma_montagens (user_id, salon_id, ate) values (auth.uid(), salao, now() + interval '12 hours')
  on conflict (user_id, salon_id) do update set ate = excluded.ate
  returning ate into ate_;
  -- as regras de gravação de serviços que estão valendo de verdade (para o diagnóstico, se a licença não passar)
  select coalesce(jsonb_agg(jsonb_build_object('nome', p.policyname, 'cmd', p.cmd, 'tipo', p.permissive, 'regra', coalesce(p.with_check, p.qual))), '[]'::jsonb)
    into regras from pg_policies p where p.schemaname = 'public' and p.tablename = 'services' and p.cmd in ('INSERT', 'ALL');
  return jsonb_build_object(
    'ok', public.is_admin_do_salao(salao),
    'ate', ate_,
    'conta', auth.uid(),
    'nos_meus_saloes', exists (select 1 from public.meus_saloes() s where s = salao),
    'papel', public.papel_no_salao(salao),
    'regras_de_servicos', regras);
end;
$$;
revoke execute on function public.plataforma_montagem_abrir(uuid) from public, anon;
grant execute on function public.plataforma_montagem_abrir(uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '287: meus_saloes, is_admin_do_salao e papel_no_salao regravadas; plataforma_montagem_abrir'; end $$;
