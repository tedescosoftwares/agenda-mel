-- Ensaio da 411: o resumo de 30 dias e os avisos que abrem a tela nova. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_sinal_pix_na_plataforma.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; molde public.appointments%rowtype; a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); p1 uuid; p2 uuid;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or chefe is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas e um horário de molde'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', pagamento_modo = 'obrigatorio', sinal_modo = 'pct', sinal_pct = 30 where id = sal;
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  delete from public.pagamentos where modelo = 'mimo';
  update public.sinal_config set taxa_modo = 'pct', taxa_pct = 5, saque_tarifa_cents = 200 where id = 1;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  r := public.plataforma_sinal() -> 'resumo';
  if (r ->> 'sinais')::int <> 0 or (r ->> 'mimo_cents')::int <> 0 or (r ->> 'saques_pagos_cents')::int <> 0 then raise exception 'A: resumo vazio: %', r; end if;
  raise notice 'A sem movimento o resumo vem zerado';

  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona, 'Banco Exemplo S.A.');
  perform public.sinal_chave_registrar(sal, true);
  perform public.sinal_ativar(sal, true);
  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 45;
  molde.id := a1; molde.start_time := '09:17'; molde.end_time := '09:47'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:17'; molde.end_time := '10:47'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;
  p1 := (public.pagamento_preparar(a1, cli) ->> 'pagamento_id')::uuid;
  p2 := (public.pagamento_preparar(a2, cli) ->> 'pagamento_id')::uuid;
  update public.pagamentos set status = 'pago', pago_em = now() - interval '2 hours', liquido_cents = 2801 where id = p1;
  update public.pagamentos set status = 'pago', pago_em = now() - interval '40 days', liquido_cents = 2801 where id = p2;   -- fora dos 30 dias

  -- B: o resumo conta só os últimos 30 dias; o saque pago entra em "saques pagos"
  delete from public.notifications where user_id = chefe and kind = 'saque_pedido';
  perform public.sinal_saque_pedir(sal);
  if not exists (select 1 from public.notifications where user_id = chefe and kind = 'saque_pedido' and action_url = '/plataforma/sinal') then raise exception 'B: o aviso do saque não abre a tela nova'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal() -> 'resumo';
  if (r ->> 'sinais')::int <> 1 or (r ->> 'bruto_cents')::int <> 3000 or (r ->> 'mimo_cents')::int <> 150 or (r ->> 'pix_cents')::int <> 199 or (r ->> 'saques_pagos_cents')::int <> 0 then raise exception 'B: resumo: %', r; end if;
  -- 420: só conclui quem conferiu no Asaas (chave de serviço), e com a transferência criada
  perform public.sinal_saque_resolver((select id from public.sinal_saques where salon_id = sal), 'aguardando_aprovacao', 'tra_ensaio_plat');
  perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claim.role', 'service_role', true);
  perform public.sinal_saque_resolver((select id from public.sinal_saques where salon_id = sal), 'pago');
  perform set_config('request.jwt.claim.role', '', true); perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_sinal() -> 'resumo';
  if (r ->> 'saques_pagos_cents')::int <> 5102 then raise exception 'B: saques pagos: %', r; end if;
  -- 421: a tarifa do saque concluído entra na receita da MIMO
  if (r ->> 'saques_pagos')::int <> 1 or (r ->> 'saques_tarifa_cents')::int <> (select tarifa_cents from public.sinal_saques where salon_id = sal) or (r ->> 'saques_tarifa_cents')::int <= 0 then raise exception 'B: tarifa dos saques: %', r; end if;
  raise notice 'B o resumo conta os sinais dos últimos 30 dias (1 sinal, R$ 30,00, R$ 1,50 da MIMO) e os saques pagos (R$ 51,02); o aviso do saque abre /plataforma/sinal';

  -- C: o aviso do pedido de troca também abre a tela nova
  delete from public.notifications where user_id = chefe and kind = 'chave_troca_pedida';
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_chave_troca_pedir(sal, 'Mudei de banco e encerrei a conta antiga.');
  if not exists (select 1 from public.notifications where user_id = chefe and kind = 'chave_troca_pedida' and action_url = '/plataforma/sinal') then raise exception 'C: o aviso da troca não abre a tela nova'; end if;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  if public.plataforma_sinal() is not null then raise exception 'C: quem é de fora leu a Plataforma'; end if;
  raise notice 'C o pedido de troca avisa a equipe e abre a tela nova; quem é de fora não lê nada';
  raise notice 'tudo certo';
end $$;
rollback;
