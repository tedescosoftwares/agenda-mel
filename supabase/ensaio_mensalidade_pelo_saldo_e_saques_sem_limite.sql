-- Ensaio da 419: a mensalidade paga com o saldo do Pix pelo app, e saques sem limite por dia.
-- Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_mensalidade_pelo_saldo_e_saques_sem_limite.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; o jsonb; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); p uuid;
  mes integer; anual integer; saldo0 integer; ate0 timestamptz; pixaberto uuid; n integer; falhou boolean;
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
  delete from public.cobrancas_mimo where salon_id = sal;
  update public.sinal_config set taxa_modo = 'pct', taxa_pct = 5, saque_tarifa_cents = 200, pix_tarifa_cents = 199 where id = 1;
  ate0 := date_trunc('day', now()) + interval '10 days 12 hours';
  insert into public.assinaturas (salon_id, situacao, pago_ate) values (sal, 'ativa', ate0)
    on conflict (salon_id) do update set situacao = 'ativa', pago_ate = excluded.pago_ate, teste_ate = null, cancelada_em = null;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  perform public.sinal_ativar(sal, true);
  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'aguardando_pagamento'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now();
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 47;
  molde.id := a1; molde.start_time := '09:23'; molde.end_time := '09:53'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:23'; molde.end_time := '10:53'; insert into public.appointments select (molde).*;
  molde.id := a3; molde.start_time := '11:23'; molde.end_time := '11:53'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;
  -- dois pagamentos de R$ 100,00: cada um deixa 100,00 − 1,99 − 5,00 = 93,01 no saldo
  p := (public.pagamento_preparar(a1, cli) ->> 'pagamento_id')::uuid; update public.pagamentos set status = 'pago', pago_em = now() - interval '3 hours' where id = p;
  p := (public.pagamento_preparar(a2, cli) ->> 'pagamento_id')::uuid; update public.pagamentos set status = 'pago', pago_em = now() - interval '2 hours' where id = p;
  saldo0 := public.sinal_saldo(sal);
  if saldo0 <> 18602 then raise exception 'preparo: o saldo devia ser 186,02, veio %', saldo0; end if;

  -- A: o que a tela mostra antes de pagar
  o := public.assinatura_pelo_saldo(sal);
  mes := (o #>> '{planos,0,total_cents}')::int; anual := (o #>> '{planos,2,total_cents}')::int;
  if not (o ->> 'disponivel')::boolean or (o ->> 'saldo_cents')::int <> saldo0 or mes <= 0 or mes > saldo0 or anual <= saldo0 then raise exception 'A: o ensaio precisa de mensal <= saldo < anual: %', o; end if;
  if not (o #>> '{planos,0,cobre}')::boolean or (o #>> '{planos,2,cobre}')::boolean or (o #>> '{planos,2,falta_cents}')::int <> anual - saldo0 then raise exception 'A: cobre/falta: %', o -> 'planos'; end if;
  if (o #>> '{planos,0,ate}')::date <> ((ate0 at time zone 'America/Sao_Paulo')::date + interval '1 month')::date then raise exception 'A: até quando: %', o #> '{planos,0}'; end if;
  raise notice 'A a tela recebe o saldo (R$ 186,02), o plano mensal (cobre) e o anual (falta), e até quando cada um deixa em dia';

  -- B: havia um Pix aberto no Asaas; pagar com o saldo tira do saldo, confirma na hora e marca o Pix para apagar
  pixaberto := (public.cobranca_manual_abrir(sal, 'pix', 1) ->> 'id')::uuid;
  update public.cobrancas_mimo set status = 'aguardando', cobranca_id = 'pay_ensaio' where id = pixaberto;
  r := public.assinatura_pagar_com_saldo(sal, 1);
  if not (r ->> 'ok')::boolean or (r ->> 'total_cents')::int <> mes or (r ->> 'saldo_cents')::int <> saldo0 - mes then raise exception 'B: retorno: %', r; end if;
  if public.sinal_saldo(sal) <> saldo0 - mes then raise exception 'B: o saldo não desceu'; end if;
  if (select count(*) from public.cobrancas_mimo where salon_id = sal and metodo = 'saldo' and status = 'pago' and total_cents = mes and cobranca_id is null) <> 1 then raise exception 'B: a cobrança paga pelo saldo'; end if;
  if (select pago_ate from public.assinaturas where salon_id = sal) < ate0 + interval '27 days' then raise exception 'B: o período não andou um mês'; end if;
  if (select situacao from public.assinaturas where salon_id = sal) <> 'ativa' then raise exception 'B: a assinatura'; end if;
  if not exists (select 1 from public.cobrancas_mimo where id = pixaberto and status = 'cancelado' and apagar_no_asaas) then raise exception 'B: o Pix aberto devia sair e ficar marcado para apagar no Asaas'; end if;
  if (select count(*) from public.sinal_usos where salon_id = sal and tipo = 'mensalidade' and valor_cents = mes) <> 1 then raise exception 'B: o uso do saldo'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if not exists (select 1 from public.cobrancas_mimo_para_cuidar(50) x where x.id = pixaberto) then raise exception 'B: a assinatura-cuidar devia receber o Pix para apagar'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.sinal_painel(sal);
  if (r ->> 'saldo_cents')::int <> saldo0 - mes or (r #>> '{composicao,usos_cents}')::int <> mes or (r #>> '{composicao,liquido_cents}')::int <> saldo0
     or jsonb_array_length(r -> 'usos') <> 1 or (r #>> '{usos,0,valor_cents}')::int <> mes or (r #>> '{usos,0,meses}')::int <> 1 then raise exception 'B: o painel: % / %', r -> 'composicao', r -> 'usos'; end if;
  if not exists (select 1 from public.notifications where user_id = chefe and kind = 'mensalidade_pelo_saldo') then raise exception 'B: a Plataforma não foi avisada'; end if;
  raise notice 'B pagou % com o saldo: período +1 mês, saldo de % para %, Pix aberto cancelado e marcado para apagar no Asaas', public.reais(mes), public.reais(saldo0), public.reais(saldo0 - mes);

  -- C: saldo que não cobre não paga nada (nem deixa cobrança pela metade)
  n := (select count(*) from public.cobrancas_mimo where salon_id = sal);
  falhou := false;
  begin perform public.assinatura_pagar_com_saldo(sal, 12); exception when others then falhou := sqlerrm like 'O saldo (%'; end;
  if not falhou then raise exception 'C: o plano anual devia ser recusado por falta de saldo'; end if;
  if (select count(*) from public.cobrancas_mimo where salon_id = sal) <> n or public.sinal_saldo(sal) <> saldo0 - mes or (select count(*) from public.sinal_usos where salon_id = sal) <> 1 then raise exception 'C: a recusa deixou rastro'; end if;
  raise notice 'C o anual (%) não cabe no saldo: recusado, e nada mudou', public.reais(anual);

  -- D: quem não é do salão não paga com o saldo dele; a confirmação interna não é chamável de fora
  perform set_config('request.jwt.claim.sub', cli::text, true);
  falhou := false;
  begin perform public.assinatura_pagar_com_saldo(sal, 1); exception when others then falhou := sqlerrm = 'Sem permissão.'; end;
  if not falhou then raise exception 'D: outra conta pagou com o saldo do salão'; end if;
  if has_function_privilege('authenticated', 'public.cobranca_mimo_confirmar_interna(uuid, text, timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.cobranca_mimo_confirmar_interna(uuid, text, timestamptz)', 'execute') then raise exception 'D: a confirmação interna está aberta'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  falhou := false;
  begin perform public.cobranca_mimo_confirmar(pixaberto); exception when others then falhou := sqlerrm = 'Só a plataforma.'; end;
  if not falhou then raise exception 'D: a dona confirmou uma cobrança na mão'; end if;
  raise notice 'D só o salão usa o próprio saldo, e a dona não confirma cobrança na mão';

  -- E: saques sem limite por dia. Saca, entra outro pagamento, saca de novo no mesmo dia.
  r := public.sinal_saque_pedir(sal);
  if (r ->> 'saldo_cents')::int <> 0 or (r #>> '{saques,0,valor_cents}')::int <> saldo0 - mes then raise exception 'E: o primeiro saque: %', r -> 'saques'; end if;
  if (r ->> 'motivo_saque') is distinct from 'O saldo precisa ser maior que a tarifa do saque.' then raise exception 'E: com saldo zero o motivo é o saldo, não o dia: %', r ->> 'motivo_saque'; end if;
  falhou := false;
  begin perform public.sinal_saque_pedir(sal); exception when others then falhou := sqlerrm like 'O saldo precisa ser maior%'; end;
  if not falhou then raise exception 'E: saque com saldo zero devia ser recusado pelo saldo'; end if;
  p := (public.pagamento_preparar(a3, cli) ->> 'pagamento_id')::uuid; update public.pagamentos set status = 'pago', pago_em = now() where id = p;
  r := public.sinal_painel(sal);
  if not (r ->> 'pode_sacar')::boolean or (r ->> 'saldo_cents')::int <> 9301 or (r #>> '{composicao,usos_cents}')::int <> 0 then raise exception 'E: depois do pagamento novo: pode_sacar %, saldo %, comp %', r ->> 'pode_sacar', r ->> 'saldo_cents', r -> 'composicao'; end if;
  r := public.sinal_saque_pedir(sal);
  if (select count(*) from public.sinal_saques q where q.salon_id = sal and q.dia = (now() at time zone 'America/Sao_Paulo')::date and q.status = 'solicitado') <> 2 then raise exception 'E: deviam ser dois saques no mesmo dia'; end if;
  if (r ->> 'saldo_cents')::int <> 0 then raise exception 'E: o segundo saque não levou o saldo'; end if;
  raise notice 'E dois saques no mesmo dia (R$ % e R$ 93,01); o saldo nunca sai duas vezes', to_char((saldo0 - mes) / 100.0, 'FM999990D00');

  raise notice 'tudo certo';
end $$;
rollback;
