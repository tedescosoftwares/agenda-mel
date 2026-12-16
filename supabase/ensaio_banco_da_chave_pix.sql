-- Ensaio da 409: o banco da chave Pix acompanha a chave. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_banco_da_chave_pix.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; molde public.appointments%rowtype; a1 uuid := gen_random_uuid(); pg uuid;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or chefe is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas e um horário de molde'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', pagamento_modo = 'obrigatorio', sinal_modo = 'pct', sinal_pct = 50 where id = sal;
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');

  -- A: a proposta mostra o banco; a recusada guarda o banco no histórico
  perform public.sinal_chave_propor(sal, 'EMAIL', 'outra@exemplo.com', 'Outra Pessoa', '***.222.333-**', 'recusada', dona, 'Banco de Fora S.A.');
  if (select banco from public.sinal_chave_eventos where salon_id = sal and evento = 'recusada') <> 'Banco de Fora S.A.' then raise exception 'A: a recusa não guardou o banco'; end if;
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona, '  Banco Exemplo S.A.  ');
  r := public.sinal_painel(sal);
  if r #>> '{proposta,banco}' <> 'Banco Exemplo S.A.' then raise exception 'A: a proposta sem banco: %', r -> 'proposta'; end if;
  if has_function_privilege('authenticated', 'public.sinal_chave_propor(uuid,text,text,text,text,text,uuid,text)', 'execute') then raise exception 'A: quem está logada grava o resultado do banco'; end if;
  raise notice 'A a conferência mostra o banco da chave; a tentativa recusada guarda o banco no histórico';

  -- B: registrada, o banco fica na chave, no aviso à titular e no histórico
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{chave,banco}' <> 'Banco Exemplo S.A.' or r -> 'proposta' <> 'null'::jsonb then raise exception 'B: a chave sem banco: %', r -> 'chave'; end if;
  if not exists (select 1 from public.notifications where user_id = dona and kind = 'chave_pix_registrada' and body like '%(Banco Exemplo S.A.)%') then raise exception 'B: o aviso não diz o banco'; end if;
  if (select banco from public.sinal_chave_eventos where salon_id = sal and evento = 'registrada') <> 'Banco Exemplo S.A.' then raise exception 'B: histórico sem banco'; end if;
  raise notice 'B registrada: o banco fica na chave, no aviso à titular e no histórico';

  -- C: o saque leva o banco; a Plataforma vê
  perform public.sinal_ativar(sal, true);
  set local session_replication_role = replica;
  molde.id := a1; molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 43; molde.start_time := '09:11'; molde.end_time := '09:41';
  insert into public.appointments select (molde).*;
  set local session_replication_role = origin;
  r := public.pagamento_preparar(a1, cli); pg := (r ->> 'pagamento_id')::uuid;
  update public.pagamentos set status = 'pago', pago_em = now(), liquido_cents = 4801 where id = pg;
  r := public.sinal_saque_pedir(sal);
  if (select chave_banco from public.sinal_saques where salon_id = sal) <> 'Banco Exemplo S.A.' then raise exception 'C: o saque sem o banco'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal();
  if r #>> '{saques,0,chave_banco}' <> 'Banco Exemplo S.A.' or (select x ->> 'chave_banco' from jsonb_array_elements(r -> 'saloes') x where x ->> 'id' = sal::text) <> 'Banco Exemplo S.A.' then raise exception 'C: a Plataforma não vê o banco: %', r -> 'saques'; end if;
  raise notice 'C o saque guarda o banco da chave, e a Plataforma vê antes de enviar';

  -- D: zerar limpa o banco; a função antiga (sem banco) continua funcionando
  update public.sinal_saques set status = 'pago', resolvido_em = now() where salon_id = sal;
  perform public.plataforma_sinal_chave_zerar(sal, 'Teste: voltar ao começo.');
  if (select chave_banco from public.sinal_contas where salon_id = sal) is not null then raise exception 'D: zerar deixou o banco'; end if;
  if (select banco from public.sinal_chave_eventos where salon_id = sal and evento = 'zerada') <> 'Banco Exemplo S.A.' then raise exception 'D: o histórico da zerada sem o banco'; end if;
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_chave_registrar(sal, true);
  if r #>> '{chave,chave}' <> '11144477735' or r #>> '{chave,banco}' is not null then raise exception 'D: registro sem banco (função publicada antes): %', r -> 'chave'; end if;
  raise notice 'D zerar limpa o banco; a consulta publicada antes desta migração (sem banco) continua registrando';
  raise notice 'tudo certo';
end $$;
rollback;
