-- Ensaio da 408: o limite de consultas de chave. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_consulta_de_chave_sem_travar_o_teste.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; r jsonb; i int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e de mais uma conta'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35' where id = sal;
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  -- A: a dona tem 5 consultas por dia
  for i in 1..5 loop
    if not (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'A: a consulta % devia passar', i; end if;
  end loop;
  r := public.sinal_chave_preparar(sal);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Você já fez 5 consultas%' then raise exception 'A: a sexta consulta passou: %', r; end if;
  raise notice 'A o salão continua com 5 consultas por dia';
  -- B: a equipe da MIMO consulta mesmo com o limite do salão esgotado, e não gasta as consultas dele
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  for i in 1..7 loop
    if not (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'B: o modo master foi barrado na consulta %', i; end if;
  end loop;
  if (select consultas from public.sinal_contas where salon_id = sal) <> 5 then raise exception 'B: o modo master gastou consulta do salão'; end if;
  raise notice 'B a equipe da MIMO (modo master) não é barrada nem contada';
  -- C: zerar a chave devolve as consultas do dia ao salão
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', chefe);
  perform public.sinal_chave_registrar(sal, true);
  perform public.plataforma_sinal_chave_zerar(sal, 'Teste: voltar ao começo.');
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if not (public.sinal_chave_preparar(sal) ->> 'ok')::boolean then raise exception 'C: depois de zerar a dona continua sem consulta'; end if;
  raise notice 'C zerar a chave devolve as consultas do dia ao salão';
  raise notice 'tudo certo';
end $$;
rollback;
