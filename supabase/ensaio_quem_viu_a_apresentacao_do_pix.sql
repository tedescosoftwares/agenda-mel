-- Ensaio da 425: quem já viu a apresentação do Pix pelo app. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_quem_viu_a_apresentacao_do_pix.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; estranha uuid; r jsonb; ap jsonb; falhou boolean; t1 timestamptz;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into estranha from public.profiles where role = 'cliente' and id not in (dona, chefe) order by id limit 1;
  if sal is null or chefe is null or estranha is null then raise exception 'o ensaio precisa de um salão com dona e duas outras contas'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  delete from public.sinal_apresentacoes where salon_id = sal;

  -- A: ninguém viu ainda
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.sinal_apresentacao_vi(sal) then raise exception 'A: disse que já viu sem ter visto'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  select x -> 'apresentacao' into ap from jsonb_array_elements(public.plataforma_sinal() -> 'saloes') x where x ->> 'id' = sal::text;
  if ap is not null and ap <> 'null'::jsonb then raise exception 'A: a Plataforma mostrou apresentação vista: %', ap; end if;
  raise notice 'A ninguém viu: a dona recebe "não vi" e a Plataforma não mostra nada';

  -- B: a dona abre (sem chegar ao fim)
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_apresentacao_marcar(sal, false);
  if not (r ->> 'contou')::boolean or not public.sinal_apresentacao_vi(sal) then raise exception 'B: abrir não ficou gravado'; end if;
  select vista_em into t1 from public.sinal_apresentacoes where salon_id = sal and user_id = dona;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  select x -> 'apresentacao' into ap from jsonb_array_elements(public.plataforma_sinal() -> 'saloes') x where x ->> 'id' = sal::text;
  if (ap ->> 'vista_em') is null or (ap ->> 'concluida_em') is not null or (ap ->> 'pessoas')::int <> 1 then raise exception 'B: a Plataforma mostrou %', ap; end if;
  raise notice 'B a dona abriu: gravado como vista, ainda sem chegar ao fim';

  -- C: chega ao fim; abrir de novo depois não apaga nem muda a primeira vez
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_apresentacao_marcar(sal, true);
  perform public.sinal_apresentacao_marcar(sal, false);
  if (select concluida_em is null or vista_em <> t1 from public.sinal_apresentacoes where salon_id = sal and user_id = dona) then raise exception 'C: o fim não ficou gravado ou a primeira vez mudou'; end if;
  raise notice 'C chegou ao fim: fica gravado e rever depois não muda nada';

  -- D: a Plataforma olhando o painel do salão não conta; quem não é do salão não grava
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.sinal_apresentacao_marcar(sal, true);
  if (r ->> 'contou')::boolean or exists (select 1 from public.sinal_apresentacoes where salon_id = sal and user_id = chefe) then raise exception 'D: a Plataforma contou como quem viu'; end if;
  perform set_config('request.jwt.claim.sub', estranha::text, true);
  falhou := false;
  begin perform public.sinal_apresentacao_marcar(sal, false); exception when others then falhou := sqlerrm = 'Sem permissão.'; end;
  if not falhou then raise exception 'D: quem não é do salão gravou'; end if;
  raise notice 'D a equipe MIMO não conta e quem não é do salão não grava';
  raise notice 'tudo certo';
end $$;
rollback;
