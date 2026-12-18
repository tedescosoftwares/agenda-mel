-- Ensaio da 420: o saque só é concluído por quem conferiu no Asaas, e a dona é avisada em cada etapa.
-- Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_saque_conferido_e_avisos.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); p uuid; sq uuid; sq2 uuid; falhou boolean;
  avisos text;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or chefe is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas e um horário de molde'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', pagamento_modo = 'obrigatorio', sinal_modo = 'pct', sinal_pct = 100 where id = sal;
  delete from public.sinal_usos; delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  delete from public.pagamentos where modelo = 'mimo';
  delete from public.notifications where kind like 'saque%';
  update public.sinal_config set taxa_modo = 'pct', taxa_pct = 5, saque_tarifa_cents = 200, pix_tarifa_cents = 199 where id = 1;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  perform public.sinal_ativar(sal, true);
  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 48;
  molde.id := a1; molde.start_time := '09:27'; molde.end_time := '09:57'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:27'; molde.end_time := '10:57'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;
  p := (public.pagamento_preparar(a1, cli) ->> 'pagamento_id')::uuid; update public.pagamentos set status = 'pago', pago_em = now() - interval '2 hours' where id = p;

  -- A: pedir o saque avisa a dona (com o prazo) e a Plataforma
  r := public.sinal_saque_pedir(sal);
  select id into sq from public.sinal_saques where salon_id = sal;
  if not exists (select 1 from public.notifications where user_id = dona and kind = 'saque_em_analise' and body like '%15 minutos%' and action_url = '/admin/sinal') then raise exception 'A: a dona não foi avisada do pedido'; end if;
  if not exists (select 1 from public.notifications where user_id = chefe and kind = 'saque_pedido') then raise exception 'A: a Plataforma não foi avisada'; end if;
  raise notice 'A pedido de saque: a dona recebe "Saque pedido" (com o prazo de 15 minutos) e a Plataforma recebe o pedido';

  -- B: ninguém conclui na mão. Nem a Plataforma, nem o serviço sem transferência no Asaas.
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  falhou := false;
  begin perform public.sinal_saque_resolver(sq, 'pago', null, null, 'pago por fora'); exception when others then falhou := sqlerrm like 'O saque só é concluído depois de conferido no Asaas%'; end;
  if not falhou then raise exception 'B: a Plataforma concluiu o saque na mão'; end if;
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true);
  falhou := false;
  begin perform public.sinal_saque_resolver(sq, 'pago'); exception when others then falhou := sqlerrm like 'Este saque não tem transferência no Asaas%'; end;
  if not falhou then raise exception 'B: concluiu um saque sem transferência no Asaas'; end if;
  perform set_config('request.jwt.claim.role', '', true);
  if (select status from public.sinal_saques where id = sq) <> 'solicitado' or exists (select 1 from public.notifications where user_id = dona and kind = 'saque_pago') then raise exception 'B: a recusa deixou rastro'; end if;
  raise notice 'B a Plataforma não conclui na mão, e sem transferência no Asaas ninguém conclui';

  -- C: a Plataforma envia (a transferência nasce no Asaas): a dona é avisada uma vez só
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.sinal_saque_resolver(sq, 'aguardando_aprovacao', 'tra_ensaio_420');
  perform public.sinal_saque_resolver(sq, 'aguardando_aprovacao');   -- conferiu e ainda não saiu
  if (select count(*) from public.notifications where user_id = dona and kind = 'saque_em_envio') <> 1 then raise exception 'C: "saque aprovado" devia chegar uma vez: %', (select count(*) from public.notifications where user_id = dona and kind = 'saque_em_envio'); end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if (r #>> '{saques,0,status}') <> 'aguardando_aprovacao' then raise exception 'C: a dona devia ver o saque sendo enviado'; end if;
  raise notice 'C enviado ao Asaas: a dona recebe "Saque aprovado" uma vez e vê o Pix sendo enviado';

  -- D: o Asaas diz que saiu (Conferir ou o aviso da transferência, com a chave de serviço): concluído
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true);
  r := public.sinal_saque_resolver(sq, 'pago');
  if (r ->> 'status') <> 'pago' then raise exception 'D: %', r; end if;
  r := public.sinal_saque_resolver(sq, 'pago');
  if not (r ->> 'repetido')::boolean then raise exception 'D: repetir devia ser quieto'; end if;
  perform set_config('request.jwt.claim.role', '', true); perform set_config('request.jwt.claim.sub', dona::text, true);
  if (select count(*) from public.notifications where user_id = dona and kind = 'saque_pago' and title = 'Saque concluído') <> 1 then raise exception 'D: "Saque concluído" devia chegar uma vez'; end if;
  r := public.sinal_painel(sal);
  if (r #>> '{saques,0,status}') <> 'pago' or (r #>> '{saques,0,resolvido_em}') is null then raise exception 'D: o painel: %', r #> '{saques,0}'; end if;
  raise notice 'D conferido no Asaas e pago: vira concluído, e a dona recebe "Saque concluído" uma vez';

  -- E: o Pix que não saiu avisa a dona e devolve o saldo
  p := (public.pagamento_preparar(a2, cli) ->> 'pagamento_id')::uuid; update public.pagamentos set status = 'pago', pago_em = now() where id = p;
  perform public.sinal_saque_pedir(sal);
  select id into sq2 from public.sinal_saques where salon_id = sal and id <> sq;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.sinal_saque_resolver(sq2, 'aguardando_aprovacao', 'tra_ensaio_420b');
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.sinal_saque_resolver(sq2, 'falhou', null, 'FAILED');
  perform set_config('request.jwt.claim.role', '', true); perform set_config('request.jwt.claim.sub', dona::text, true);
  if not exists (select 1 from public.notifications where user_id = dona and kind = 'saque_falhou' and body like '%voltou para o seu saldo%') then raise exception 'E: a dona não soube que o saque não saiu'; end if;
  if public.sinal_saldo(sal) <> 9301 then raise exception 'E: o saldo devia voltar (93,01): %', public.sinal_saldo(sal); end if;
  select string_agg(kind, ', ' order by created_at) into avisos from public.notifications where user_id = dona and kind like 'saque%';
  raise notice 'E o Pix que não saiu: a dona é avisada e o saldo volta. Avisos da dona, na ordem: %', avisos;

  raise notice 'tudo certo';
end $$;
rollback;
