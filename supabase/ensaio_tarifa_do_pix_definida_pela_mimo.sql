-- Ensaio da 412: a tarifa do Pix descontada do salão é a definida na Plataforma. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_tarifa_do_pix_definida_pela_mimo.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; c jsonb; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); p1 uuid; p2 uuid; p3 uuid;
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
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 46;
  molde.id := a1; molde.start_time := '09:19'; molde.end_time := '09:49'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:19'; molde.end_time := '10:49'; insert into public.appointments select (molde).*;
  molde.id := a3; molde.start_time := '11:19'; molde.end_time := '11:49'; molde.price_cents := 300; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;

  -- A: o pagamento nasce com a tarifa do Pix da hora; o Asaas cobrar MENOS não aumenta o saldo do salão
  p1 := (public.pagamento_preparar(a1, cli) ->> 'pagamento_id')::uuid;
  if (select pix_cents from public.pagamentos where id = p1) <> 199 then raise exception 'A: o pagamento não gravou a tarifa do Pix'; end if;
  update public.pagamentos set status = 'pago', pago_em = now() - interval '2 hours', liquido_cents = 2901 where id = p1;   -- o Asaas cobrou só R$ 0,99
  r := public.sinal_painel(sal);
  if (r ->> 'saldo_cents')::int <> 2651 then raise exception 'A: o saldo devia ser 30,00 − 1,99 − 1,50 = 26,51, veio %', r ->> 'saldo_cents'; end if;
  if (r #>> '{extrato,0,tarifa_pix_cents}')::int <> 199 or (r #>> '{extrato,0,liquido_cents}')::int <> 2651
     or (r #>> '{composicao,pix_cents}')::int <> 199 or (r #>> '{composicao,liquido_cents}')::int <> 2651 then raise exception 'A: o extrato: % / %', r #> '{extrato,0}', r -> 'composicao'; end if;
  raise notice 'A o Asaas cobrou R$ 0,99 e o salão foi descontado em R$ 1,99 (a tarifa definida): saldo de R$ 26,51';

  -- B: mudar a tarifa vale para os sinais novos; o Asaas cobrar MAIS também não muda o saldo
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_config_salvar('{"taxa_modo": "pct", "taxa_pct": 5, "pix_tarifa_cents": 150}');
  if (select pix_cents from public.pagamentos where id = p1) <> 199 then raise exception 'B: mudar a tarifa mexeu no pagamento antigo'; end if;
  p2 := (public.pagamento_preparar(a2, cli) ->> 'pagamento_id')::uuid;
  if (select pix_cents from public.pagamentos where id = p2) <> 150 then raise exception 'B: o pagamento novo não pegou a tarifa nova'; end if;
  update public.pagamentos set status = 'pago', pago_em = now() - interval '1 hour', liquido_cents = 2700 where id = p2;   -- o Asaas cobrou R$ 3,00
  if public.sinal_saldo(sal) <> 2651 + 2700 then raise exception 'B: saldo com o segundo sinal devia ser 26,51 + (30,00 − 1,50 − 1,50): %', public.sinal_saldo(sal); end if;
  r := public.plataforma_sinal() -> 'resumo';
  if (r ->> 'pix_cents')::int <> 349 or (r ->> 'pix_asaas_cents')::int <> 399 or (r ->> 'mimo_cents')::int <> 300 then raise exception 'B: a Plataforma: %', r; end if;
  raise notice 'B a tarifa nova (R$ 1,50) vale só para o sinal novo; a Plataforma vê o descontado (R$ 3,49) e o que o Asaas cobrou (R$ 3,99)';

  -- C: a tarifa nunca passa do próprio sinal
  p3 := (public.pagamento_preparar(a3, cli) ->> 'pagamento_id')::uuid;
  select to_jsonb(p) into c from public.pagamentos p where p.id = p3;
  if (c ->> 'valor_cents')::int <> 100 or (c ->> 'pix_cents')::int <> 100 or (c ->> 'mimo_cents')::int <> 5 then raise exception 'C: sinal de R$ 1,00: %', c; end if;
  if public.sinal_pix_de(100000) <> 150 or public.sinal_pix_de(0) <> 0 then raise exception 'C: sinal_pix_de'; end if;
  if has_function_privilege('authenticated', 'public.sinal_pix_de(integer)', 'execute') then raise exception 'C: sinal_pix_de aberta'; end if;
  raise notice 'C num sinal menor que a tarifa, a tarifa é o próprio sinal (nunca mais que ele)';
  raise notice 'tudo certo';
end $$;
rollback;
