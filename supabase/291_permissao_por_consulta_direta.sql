-- 291 · "Esta conta administra este salão?" respondida por consulta direta (4.71)
--
-- is_admin_do_salao() é chamada pelas regras de quase todas as tabelas, uma vez por linha lida (agenda, serviços,
-- equipe, clientes). Até aqui ela montava a lista inteira de salões da conta (meus_saloes(), que desde a 286 junta
-- três consultas) e procurava o salão nela, a cada linha. Agora pergunta direto pelo salão da linha, pelas chaves
-- primárias: é dona? é admin ou recepção dele? e só se não for nenhuma das duas, é da Plataforma (289)?
-- A resposta é a mesma de antes para todo mundo; muda só o custo. meus_saloes() continua como está, para quem lista.

create or replace function public.is_admin_do_salao(salao uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select case
    when salao is null or auth.uid() is null then false
    when exists (select 1 from public.salon_members m where m.salon_id = salao and m.user_id = auth.uid() and m.papel in ('admin', 'recepcao')) then true
    when exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid()) then true
    else exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'plataforma')
  end;
$$;
grant execute on function public.is_admin_do_salao(uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '291: is_admin_do_salao por consulta direta'; end $$;
