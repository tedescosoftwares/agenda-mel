-- Ensaio da 410: a composição do saldo para sacar. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_saldo_discriminado.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; c jsonb; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); p1 uuid; p2 uuid; p3 uuid; sq uuid;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or chefe is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas e um horário de molde'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725', full_name = 'Cliente Ensaio' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', pagamento_modo = 'obrigatorio', sinal_modo = 'pct', sinal_pct = 30 where id = sal;
  delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  delete from public.pagamentos where salon_id = sal and modelo = 'mimo';
  update public.sinal_config set taxa_modo = 'pct', taxa_pct = 5, saque_tarifa_cents = 200 where id = 1;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  perform public.sinal_ativar(sal, true);
  c := public.sinal_painel(sal) -> 'composicao';
  if (c ->> 'quantos')::int <> 0 or (c ->> 'liquido_cents')::int <> 0 or jsonb_array_length(c -> 'sinais') <> 0 or c ->> 'desde' is not null then raise exception 'A: sem sinal nenhum: %', c; end if;
  raise notice 'A sem sinal recebido a composição vem vazia';

  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 44;
  molde.id := a1; molde.start_time := '09:13'; molde.end_time := '09:43'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:13'; molde.end_time := '10:43'; insert into public.appointments select (molde).*;
  molde.id := a3; molde.start_time := '11:13'; molde.end_time := '11:43'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;
  p1 := (public.pagamento_preparar(a1, cli) ->> 'pagamento_id')::uuid;
  p2 := (public.pagamento_preparar(a2, cli) ->> 'pagamento_id')::uuid;
  update public.pagamentos set status = 'pago', pago_em = now() - interval '3 hours', liquido_cents = 2801 where id = p1;
  update public.pagamentos set status = 'pago', pago_em = now() - interval '2 hours', liquido_cents = 2801 where id = p2;

  -- B: dois sinais de R$ 30,00: 60,00 − 3,98 de Pix − 3,00 da MIMO = 53,02, igual ao saldo
  r := public.sinal_painel(sal); c := r -> 'composicao';
  if (c ->> 'quantos')::int <> 2 or (c ->> 'bruto_cents')::int <> 6000 or (c ->> 'pix_cents')::int <> 398 or (c ->> 'mimo_cents')::int <> 300
     or (c ->> 'liquido_cents')::int <> 5302 or (r ->> 'saldo_cents')::int <> 5302 then raise exception 'B: a conta: % (saldo %)', c - 'sinais', r ->> 'saldo_cents'; end if;
  if jsonb_array_length(c -> 'sinais') <> 2 or c #>> '{sinais,0,cliente}' <> 'Cliente Ensaio' or (c #>> '{sinais,0,valor_cents}')::int <> 3000
     or (c #>> '{sinais,0,tarifa_pix_cents}')::int <> 199 or (c #>> '{sinais,0,taxa_mimo_cents}')::int <> 150 or (c #>> '{sinais,0,liquido_cents}')::int <> 2651 then raise exception 'B: a linha do sinal: %', c #> '{sinais,0}'; end if;
  raise notice 'B dois sinais de R$ 30,00: R$ 60,00 − R$ 3,98 (Pix) − R$ 3,00 (MIMO) = R$ 53,02, igual ao saldo; cada linha diz de quem é e o que saiu';

  -- C: depois do saque, só os sinais novos entram na composição
  r := public.sinal_saque_pedir(sal);
  c := r -> 'composicao';
  if (c ->> 'quantos')::int <> 0 or (r ->> 'saldo_cents')::int <> 0 or c ->> 'desde' is null then raise exception 'C: depois do saque: % (saldo %)', c, r ->> 'saldo_cents'; end if;
  p3 := (public.pagamento_preparar(a3, cli) ->> 'pagamento_id')::uuid;
  update public.pagamentos set status = 'pago', pago_em = now() + interval '1 minute', liquido_cents = 2801 where id = p3;
  r := public.sinal_painel(sal); c := r -> 'composicao';
  if (c ->> 'quantos')::int <> 1 or (c ->> 'liquido_cents')::int <> 2651 or (r ->> 'saldo_cents')::int <> 2651 then raise exception 'C: sinal novo depois do saque: % (saldo %)', c - 'sinais', r ->> 'saldo_cents'; end if;
  raise notice 'C depois de um saque, só os sinais novos compõem o saldo (R$ 26,51)';

  -- D: saque recusado devolve o valor: aparece como diferença entre o saldo e os sinais (a tela chama de saldo anterior)
  select id into sq from public.sinal_saques where salon_id = sal;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.sinal_saque_resolver(sq, 'recusado', null, null, 'chave errada');
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal); c := r -> 'composicao';
  if (r ->> 'saldo_cents')::int <> 7953 or (c ->> 'quantos')::int <> 3 or (c ->> 'liquido_cents')::int <> 7953 or c ->> 'desde' is not null then raise exception 'D: saque recusado: % (saldo %)', c - 'sinais', r ->> 'saldo_cents'; end if;
  -- e um Pix devolvido pela MIMO sai da composição e do saldo
  update public.pagamentos set status = 'estornado' where id = p1;
  r := public.sinal_painel(sal); c := r -> 'composicao';
  if (r ->> 'saldo_cents')::int <> 5302 or (c ->> 'liquido_cents')::int <> 5302 or (c ->> 'quantos')::int <> 2 then raise exception 'D: Pix devolvido: % (saldo %)', c - 'sinais', r ->> 'saldo_cents'; end if;
  raise notice 'D saque recusado volta para a composição; Pix devolvido sai dela e do saldo';
  raise notice 'tudo certo';
end $$;
rollback;
